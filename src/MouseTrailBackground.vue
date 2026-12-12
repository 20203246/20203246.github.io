<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const canvasRef = ref(null)

/* 小球颜色：灰蓝为主，少量橙/蓝点缀 */
const COLORS = [
  { rgb: '148, 163, 184', weight: 0.5 }, // slate
  { rgb: '79, 109, 245', weight: 0.25 }, // blue
  { rgb: '255, 107, 53', weight: 0.25 }, // orange
]

const GRAVITY = 0.22 // 重力加速度 px/frame²
const DRAG = 0.99 // 空气阻力
const RESTITUTION = 0.5 // 地面弹跳能量保留
const WALL_RESTITUTION = 0.5
const FLOOR_FRICTION = 0.9 // 落地时水平减速
const MAX_SPEED = 12
const SPRING = 0.02 // 按住左键的引力：向偏好半径收敛
const SWIRL = 0.12 // 切向分量，绕鼠标流转
const SHELL_MIN = 40 // 云团半径范围（每球有自己的偏好半径，避免结成硬环）
const SHELL_MAX = 110
const HOP_CHANCE = 0.0008 // 静止在地面时偶尔轻跳，保持画面生机
const BALL_RESTITUTION = 0.3 // 球间碰撞弹性

let ctx = null
let rafId = 0
let running = false
let W = 0
let H = 0
let balls = []
const mouse = { x: -1e4, y: -1e4 }
let pressing = false // 鼠标左键是否按住（按住才有吸引力）
let attraction = 0 // 0 = 重力弹跳，1 = 引力云团，平滑过渡

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

function pickColor() {
  const r = Math.random()
  let acc = 0
  for (const c of COLORS) {
    acc += c.weight
    if (r <= acc) return c.rgb
  }
  return COLORS[0].rgb
}

function makeBall() {
  const r = 3.5 + Math.random() * 3.5 // 半径 3.5–7px，比之前大一圈
  return {
    x: Math.random() * W,
    y: Math.random() * H * 0.5, // 从上半屏落下，开场即弹跳
    vx: (Math.random() - 0.5) * 2,
    vy: 0,
    r,
    m: r * r, // 质量 ∝ 半径²，大球撞开小球
    prefR: SHELL_MIN + Math.random() * (SHELL_MAX - SHELL_MIN),
    orbit: Math.random() < 0.5 ? 1 : -1,
    rgb: pickColor(),
  }
}

function initBalls() {
  // 球变大后适当减少数量，避免堆得太满
  const count = Math.min(90, Math.max(40, Math.round((W * H) / 26000)))
  balls = Array.from({ length: count }, makeBall)
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  W = window.innerWidth
  H = window.innerHeight
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.width = Math.round(W * dpr)
  canvas.height = Math.round(H * dpr)
  // 必须显式设置 CSS 尺寸：canvas 是替换元素，inset:0 不会拉伸它，
  // 否则高分屏下位图像素被当成 CSS 像素，画面整体向右下偏移
  canvas.style.width = `${W}px`
  canvas.style.height = `${H}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

/* 小球：实心圆 + 高光，速度越快越亮 */
function drawBall(p, speed) {
  const alpha = 0.5 + Math.min(0.25, speed * 0.03)

  ctx.fillStyle = `rgba(${p.rgb}, ${alpha.toFixed(3)})`
  ctx.beginPath()
  ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
  ctx.beginPath()
  ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.35, p.r * 0.32, 0, Math.PI * 2)
  ctx.fill()
}

/* 球间碰撞：位置修正 + 接近时施加冲量，小球能堆叠滚动 */
function collide() {
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i]
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const minDist = a.r + b.r
      if (Math.abs(dx) > minDist || Math.abs(dy) > minDist) continue
      const dist = Math.hypot(dx, dy)
      if (dist <= 0 || dist >= minDist) continue

      const nx = dx / dist
      const ny = dy / dist
      const total = a.m + b.m

      const corr = (minDist - dist) * 0.4
      a.x -= nx * corr * (b.m / total)
      a.y -= ny * corr * (b.m / total)
      b.x += nx * corr * (a.m / total)
      b.y += ny * corr * (a.m / total)

      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
      if (rel < 0) {
        const imp = (-(1 + BALL_RESTITUTION) * rel) / (1 / a.m + 1 / b.m)
        a.vx -= (imp * nx) / a.m
        a.vy -= (imp * ny) / a.m
        b.vx += (imp * nx) / b.m
        b.vy += (imp * ny) / b.m
      }
    }
  }
}

function tick() {
  ctx.clearRect(0, 0, W, H)
  // 只有按住鼠标左键才有吸引力，松开后平滑过渡回重力模式
  attraction += ((pressing ? 1 : 0) - attraction) * 0.06

  for (const p of balls) {
    // 重力；鼠标活跃时大幅减弱，小球才能浮起环绕光标
    p.vy += GRAVITY * (1 - attraction * 0.9)

    // 微弱抖动保持活性
    const brown = 0.05 * (1 - attraction * 0.8)
    p.vx += (Math.random() * 2 - 1) * brown
    p.vy += (Math.random() * 2 - 1) * brown

    // 鼠标引力云团：拉向各自偏好半径 + 切向流转
    if (attraction > 0.01) {
      const dx = mouse.x - p.x
      const dy = mouse.y - p.y
      const dist = Math.hypot(dx, dy) || 1
      const nx = dx / dist
      const ny = dy / dist
      const spring = (dist - p.prefR) * SPRING * attraction
      const swirl = attraction * SWIRL * p.orbit
      p.vx += nx * spring - ny * swirl
      p.vy += ny * spring + nx * swirl
    }

    // 静卧地面时偶尔轻跳
    if (
      attraction < 0.1 &&
      p.y > H - p.r - 1 &&
      Math.abs(p.vy) < 0.5 &&
      Math.random() < HOP_CHANCE
    ) {
      p.vy -= 3 + Math.random() * 4
      p.vx += (Math.random() - 0.5) * 2
    }

    p.vx *= DRAG
    p.vy *= DRAG

    const speed = Math.hypot(p.vx, p.vy)
    if (speed > MAX_SPEED) {
      p.vx = (p.vx / speed) * MAX_SPEED
      p.vy = (p.vy / speed) * MAX_SPEED
    }

    p.x += p.vx
    p.y += p.vy

    // 边界反弹
    if (p.x < p.r) {
      p.x = p.r
      p.vx = Math.abs(p.vx) * WALL_RESTITUTION
    } else if (p.x > W - p.r) {
      p.x = W - p.r
      p.vx = -Math.abs(p.vx) * WALL_RESTITUTION
    }
    if (p.y < p.r) {
      p.y = p.r
      p.vy = Math.abs(p.vy) * WALL_RESTITUTION
    } else if (p.y > H - p.r) {
      p.y = H - p.r
      p.vy = -Math.abs(p.vy) * RESTITUTION
      p.vx *= FLOOR_FRICTION
      if (Math.abs(p.vy) < 0.4) p.vy = 0 // 停住微小弹跳
    }
  }

  collide()

  for (const p of balls) drawBall(p, Math.hypot(p.vx, p.vy))

  rafId = requestAnimationFrame(tick)
}

/* prefers-reduced-motion：只画一帧静态小球，不启动动画 */
function drawStatic() {
  ctx.clearRect(0, 0, W, H)
  for (const p of balls) drawBall(p, 1)
}

function start() {
  if (!running && !reducedMotion.matches) {
    running = true
    rafId = requestAnimationFrame(tick)
  }
}

function stop() {
  running = false
  cancelAnimationFrame(rafId)
}

function onPointerMove(event) {
  mouse.x = event.clientX
  mouse.y = event.clientY
}

/* 按住左键 = 引力开启；松开或移出窗口都关闭，避免按键卡住 */
function onPointerDown(event) {
  if (event.button === 0) pressing = true
  mouse.x = event.clientX
  mouse.y = event.clientY
}

function releasePress() {
  pressing = false
}

function onPointerOut(event) {
  if (!event.relatedTarget) pressing = false
}

function onVisibilityChange() {
  if (document.hidden) stop()
  else start()
}

onMounted(() => {
  const canvas = canvasRef.value
  ctx = canvas.getContext('2d')
  resize()
  initBalls()

  if (reducedMotion.matches) {
    drawStatic()
  } else {
    start()
  }

  window.addEventListener('resize', resize)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointerup', releasePress)
  document.addEventListener('mouseout', onPointerOut)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  stop()
  window.removeEventListener('resize', resize)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerdown', onPointerDown)
  window.removeEventListener('pointerup', releasePress)
  document.removeEventListener('mouseout', onPointerOut)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <canvas ref="canvasRef" class="mouse-trail" aria-hidden="true"></canvas>
</template>