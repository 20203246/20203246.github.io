<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

const STORAGE_KEY = 'ub-sim-config-v1'

/* ===== 固定规格：Block / Bank / Bank Group 结构 ===== */
const BLOCK_BYTES = 32
const BANK_BYTES = 4 * 1024
const BANKS_PER_GROUP = 3
const BLOCKS_PER_BANK = BANK_BYTES / BLOCK_BYTES
const GROUP_KB = (BANK_BYTES * BANKS_PER_GROUP) / 1024

/* ===== 容量：按芯片型号预设；1 个 Bank Group = 12 KB = 384 Block ===== */
const BLOCKS_PER_GROUP = BLOCKS_PER_BANK * BANKS_PER_GROUP

/*
 * 芯片预设：容量需为 12 KB 的整数倍（保证 Bank Group 完整）。
 * 910 的 192 KB 是已知规格；其余型号容量暂为占位，拿到实际规格后只改这里即可。
 */
const CHIP_PRESETS = [
  { id: '910', label: 'Ascend 910', capacityKb: 192 },
  { id: '950', label: 'Ascend 950', capacityKb: 384 },
]
const DEFAULT_CHIP_ID = '910'

const storedConfig = loadStoredConfig()
const chipId = ref(
  CHIP_PRESETS.some((chip) => chip.id === storedConfig?.chipId)
    ? storedConfig.chipId
    : DEFAULT_CHIP_ID
)
const currentChip = computed(() => CHIP_PRESETS.find((chip) => chip.id === chipId.value) || CHIP_PRESETS[0])
const capacityKb = computed(() => currentChip.value.capacityKb)

function selectChip(nextId) {
  if (!CHIP_PRESETS.some((chip) => chip.id === nextId)) return
  chipId.value = nextId
}

const groupCount = computed(() => Math.max(1, Math.round(capacityKb.value / GROUP_KB)))
const bankCount = computed(() => groupCount.value * BANKS_PER_GROUP)
const totalBlocks = computed(() => bankCount.value * BLOCKS_PER_BANK)

/* Block 数量：能写成 n = 384 × 2^k 时用该形式展示 */
function formatBlockCount(blocks) {
  const numeric = Number(blocks)
  if (!Number.isFinite(numeric) || numeric <= 0) return '0'
  if (numeric % BLOCKS_PER_GROUP !== 0) return `${numeric}`
  const groups = numeric / BLOCKS_PER_GROUP
  if (!Number.isInteger(Math.log2(groups))) return `${numeric}`
  return `384 × 2^${Math.log2(groups)}`
}

const groups = computed(() =>
  Array.from({ length: groupCount.value }, (_, groupIndex) => ({
    index: groupIndex,
    startKb: groupIndex * GROUP_KB,
    endKb: (groupIndex + 1) * GROUP_KB,
    banks: Array.from({ length: BANKS_PER_GROUP }, (_, slot) => ({
      slot,
      index: groupIndex * BANKS_PER_GROUP + slot,
      blocks: Array.from({ length: BLOCKS_PER_BANK }, (_, block) => block),
    })),
  }))
)

/* ===== 输入配置：长度 × 类型字节数，向上取整到 Block ===== */
const TYPE_OPTIONS = [
  { value: 'float', label: 'float / fp32 · 4 B', short: 'float', bytes: 4 },
  { value: 'half', label: 'half / fp16 · 2 B', short: 'half', bytes: 2 },
  { value: 'bfloat16', label: 'bfloat16 · 2 B', short: 'bfloat16', bytes: 2 },
  { value: 'double', label: 'double / fp64 · 8 B', short: 'double', bytes: 8 },
  { value: 'fp8', label: 'fp8 · 1 B', short: 'fp8', bytes: 1 },
  { value: 'int', label: 'int / int32 · 4 B', short: 'int', bytes: 4 },
  { value: 'uint', label: 'uint / uint32 · 4 B', short: 'uint', bytes: 4 },
  { value: 'int8', label: 'int8 · 1 B', short: 'int8', bytes: 1 },
  { value: 'uint8', label: 'uint8 · 1 B', short: 'uint8', bytes: 1 },
  { value: 'int16', label: 'int16 · 2 B', short: 'int16', bytes: 2 },
  { value: 'uint16', label: 'uint16 · 2 B', short: 'uint16', bytes: 2 },
  { value: 'int64', label: 'int64 · 8 B', short: 'int64', bytes: 8 },
  { value: 'uint64', label: 'uint64 · 8 B', short: 'uint64', bytes: 8 },
]
const TYPE_BY_VALUE = Object.fromEntries(TYPE_OPTIONS.map((option) => [option.value, option]))

const INPUT_PALETTE = [
  '#f97316',
  '#ec4899',
  '#eab308',
  '#22c55e',
  '#ef4444',
  '#0ea5e9',
  '#d946ef',
  '#84cc16',
  '#f43f5e',
  '#14b8a6',
  '#a16207',
  '#6366f1',
]

let nextInputId = 0
let nextColorIndex = 0
let spareColors = []

function createInput({ id, name, type = 'float', length = 256, color } = {}) {
  if (id && name && TYPE_BY_VALUE[type] && color) {
    return { id, name, type, length: Math.max(1, Math.floor(Number(length) || 1)), color }
  }
  const numeric = /^in-(\d+)$/u.exec(id || '')
  const idNum = numeric ? Number(numeric[1]) : nextInputId++
  nextInputId = Math.max(nextInputId, idNum + 1)
  return {
    id: id ? `in-${idNum}` : `in-${idNum}`,
    name: name ?? `input${idNum}`,
    type,
    length,
    color: color || spareColors[0] || INPUT_PALETTE[nextColorIndex++ % INPUT_PALETTE.length],
  }
}

function makeSpareColors(usedIds) {
  return INPUT_PALETTE.filter((color) => !usedIds.has(color))
}

function loadStoredConfig() {
  if (typeof window === 'undefined') return null
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null')
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

function loadInitialInputs() {
  const stored = loadStoredConfig()
  const storedInputs = Array.isArray(stored?.inputs) ? stored.inputs : null
  if (storedInputs) return storedInputs.map((item) => createInput(item))
  return [
    createInput({ type: 'float', length: 1024 }),
    createInput({ type: 'half', length: 700 }),
    createInput({ type: 'int8', length: 3000 }),
  ]
}

const inputs = ref(loadInitialInputs())
spareColors = makeSpareColors(new Set(inputs.value.map((item) => item.color)))
nextColorIndex = INPUT_PALETTE.indexOf(spareColors[0] || '') + 1 || 0

function addInput() {
  const color = spareColors[0]
  if (color) spareColors = spareColors.slice(1)
  inputs.value.push(createInput({ ...(color ? { color } : {}) }))
}

function removeInput(id) {
  const removed = inputs.value.find((input) => input.id === id)
  inputs.value = inputs.value.filter((input) => input.id !== id)
  if (removed && !spareColors.includes(removed.color)) {
    spareColors = [...spareColors, removed.color]
  }
}

function saveConfig() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        chipId: chipId.value,
        inputs: inputs.value.map(({ id, name, type, length, color }) => ({
          id,
          name,
          type,
          length,
          color,
        })),
      })
    )
  } catch {
    // localStorage 不可用（隐私模式等）时静默忽略
  }
}

function normalizeLength(input) {
  const numeric = Number(input.length)
  input.length = Number.isFinite(numeric) ? Math.max(1, Math.floor(numeric)) : 1
}

/* 单个输入最多能放下的元素个数（按整个 UB 容量算） */
function maxLengthFor(item) {
  const bytesPerElement = item.typeBytes || TYPE_BY_VALUE[item.type]?.bytes || 4
  return Math.max(1, Math.floor((totalBlocks.value * BLOCK_BYTES) / bytesPerElement))
}

/* 滚轮在滑块上也能调整：向上增大、向下减小 */
function onSliderWheel(input, event) {
  const delta = event.deltaY < 0 ? 1 : event.deltaY > 0 ? -1 : 0
  if (!delta) return
  const max = maxLengthFor(input)
  const current = Number(input.length) || 1
  input.length = Math.min(max, Math.max(1, Math.round(current) + delta))
}



const allocations = computed(() => {
  let cursor = 0
  let blocked = false

  return inputs.value.map((input) => {
    const type = TYPE_BY_VALUE[input.type] || TYPE_BY_VALUE.float
    const rawLength = Number(input.length)
    const length = Number.isFinite(rawLength) ? Math.max(0, Math.floor(rawLength)) : 0
    const bytes = length * type.bytes
    const blocks = bytes > 0 ? Math.ceil(bytes / BLOCK_BYTES) : 0

    let startBlock = null
    if (blocks > 0) {
      if (!blocked && cursor + blocks <= totalBlocks.value) {
        startBlock = cursor
        cursor += blocks
      } else {
        blocked = true
      }
    }

    return {
      ...input,
      source: input,
      name: String(input.name || '').trim() || '未命名输入',
      typeLabel: type.short,
      typeBytes: type.bytes,
      length,
      bytes,
      paddedBytes: blocks * BLOCK_BYTES,
      blocks,
      allocated: startBlock !== null,
      overflow: blocks > 0 && startBlock === null,
      startBlock,
      endBlock: startBlock !== null ? startBlock + blocks - 1 : null,
    }
  })
})

const allocationById = computed(() => new Map(allocations.value.map((item) => [item.id, item])))

const usedBlocks = computed(() =>
  allocations.value.reduce((sum, item) => sum + (item.allocated ? item.blocks : 0), 0)
)
const usedBytes = computed(() => usedBlocks.value * BLOCK_BYTES)

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes % 1024 === 0) return `${bytes / 1024} KB`
  return `${(bytes / 1024).toFixed(2)} KB`
}

/* 每个输入在 UB 中的连续 Block 区间，按 Bank 切成若干段浮层 */
const overlaysByBank = computed(() => {
  const map = new Map()

  for (const item of allocations.value) {
    if (!item.allocated) continue

    let block = item.startBlock
    const end = item.startBlock + item.blocks
    let segment = 0

    while (block < end) {
      const globalBank = Math.floor(block / BLOCKS_PER_BANK)
      const bankStart = globalBank * BLOCKS_PER_BANK
      const segmentEnd = Math.min(end, bankStart + BLOCKS_PER_BANK)
      const groupIndex = Math.floor(globalBank / BANKS_PER_GROUP)
      const bankSlot = globalBank % BANKS_PER_GROUP
      const key = `${groupIndex}-${bankSlot}`

      if (!map.has(key)) map.set(key, [])
      map.get(key).push({
        key: `${item.id}-${segment++}`,
        inputId: item.id,
        color: item.color,
        startCol: block - bankStart,
        span: segmentEnd - block,
      })

      block = segmentEnd
    }
  }

  return map
})

/* ===== 悬停提示 ===== */
const hovered = ref(null)
const tooltip = ref(null)

function hex(value, width = 4) {
  return `0x${value.toString(16).toUpperCase().padStart(width, '0')}`
}

function describe(groupIndex, bankSlot, blockIndex) {
  const globalBlock = (groupIndex * BANKS_PER_GROUP + bankSlot) * BLOCKS_PER_BANK + blockIndex
  const globalBank = groupIndex * BANKS_PER_GROUP + bankSlot
  const start = globalBlock * BLOCK_BYTES
  return {
    bg: groupIndex,
    bankSlot,
    globalBank,
    block: blockIndex,
    globalBlock,
    globalBlockNo: globalBlock + 1,
    start,
    end: start + BLOCK_BYTES - 1,
    offsetKb: start / 1024,
  }
}

function placeTooltip(clientX, clientY) {
  const tip = tooltip.value
  if (!tip) return
  const width = tip.offsetWidth || 312
  const height = tip.offsetHeight || 220
  let left = clientX + 18
  let top = clientY + 18
  if (left + width > window.innerWidth - 8) left = clientX - width - 18
  if (top + height > window.innerHeight - 8) top = clientY - height - 18
  tip.style.left = `${Math.max(8, left)}px`
  tip.style.top = `${Math.max(8, top)}px`
}

function applyHovered(info, event) {
  const changed = !hovered.value || hovered.value.key !== info.key

  if (changed) hovered.value = info

  if (changed) {
    nextTick(() => placeTooltip(event.clientX, event.clientY))
  } else {
    placeTooltip(event.clientX, event.clientY)
  }
}

function onPointerMove(event) {
  const target = event.target instanceof Element ? event.target : null
  if (!target) {
    hovered.value = null
    return
  }

  const overlayEl = target.closest('.ub-input-overlay')
  if (overlayEl) {
    const item = allocationById.value.get(overlayEl.dataset.inputId)
    if (item) {
      const bg = Number(overlayEl.dataset.group)
      const bankSlot = Number(overlayEl.dataset.bank)
      applyHovered(
        {
          kind: 'input',
          key: `input-${item.id}-${bg}-${bankSlot}`,
          ...item,
          bg,
          bankSlot,
        },
        event
      )
      return
    }
  }

  const blockEl = target.closest('.ub-block')
  if (!blockEl) {
    hovered.value = null
    return
  }

  const info = describe(
    Number(blockEl.dataset.group),
    Number(blockEl.dataset.bank),
    Number(blockEl.dataset.block)
  )
  applyHovered({ kind: 'block', key: `block-${info.bg}-${info.bankSlot}-${info.block}`, ...info }, event)
}

function onPointerLeave() {
  hovered.value = null
}

/* ===== 悬浮设置面板：可拖动，默认停靠右侧 ===== */
const panelRef = ref(null)
const panelPos = ref(null)
const dragging = ref(false)
let dragState = null

const panelStyle = computed(() => {
  if (!panelPos.value) return {}
  return {
    left: `${panelPos.value.left}px`,
    top: `${panelPos.value.top}px`,
    right: 'auto',
  }
})

function clampPanel(left, top) {
  const el = panelRef.value
  if (!el) return { left, top }
  const maxLeft = Math.max(8, window.innerWidth - el.offsetWidth - 8)
  const maxTop = Math.max(8, window.innerHeight - el.offsetHeight - 8)
  return {
    left: Math.min(Math.max(8, left), maxLeft),
    top: Math.min(Math.max(8, top), maxTop),
  }
}

function startDrag(event) {
  if (event.button !== 0) return
  const el = panelRef.value
  if (!el) return

  const rect = el.getBoundingClientRect()
  dragState = {
    pointerId: event.pointerId,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
  }
  dragging.value = true
  event.currentTarget.setPointerCapture?.(event.pointerId)
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
  event.preventDefault()
}

function onDragMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  panelPos.value = clampPanel(
    event.clientX - dragState.offsetX,
    event.clientY - dragState.offsetY
  )
}

function endDrag(event) {
  if (dragState && event && event.pointerId !== dragState.pointerId) return
  dragState = null
  dragging.value = false
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
}

function onResize() {
  if (panelPos.value) {
    panelPos.value = clampPanel(panelPos.value.left, panelPos.value.top)
  }
}

/* 芯片型号变化后旧的悬停信息不再有效 */
watch(chipId, () => {
  hovered.value = null
})

/* 容量与输入配置改动时写入浏览器本地存储 */
watch([chipId, inputs], saveConfig, { deep: true })

onMounted(() => {
  window.addEventListener('scroll', onPointerLeave, { passive: true })
  window.addEventListener('resize', onResize)
  saveConfig()
})

onUnmounted(() => {
  window.removeEventListener('scroll', onPointerLeave)
  window.removeEventListener('resize', onResize)
  endDrag()
})
</script>

<template>
  <section class="ub-page" aria-label="NPU Unified Buffer 模拟">
    <!-- 悬浮容量设置面板（默认右侧，可拖动） -->
    <aside
      ref="panelRef"
      class="ub-panel"
      :class="{ 'is-dragging': dragging }"
      :style="panelStyle"
      aria-label="UB 容量设置"
    >
      <div class="ub-panel-head" @pointerdown="startDrag">
        <span class="ub-panel-grip" aria-hidden="true">⋮⋮</span>
        <span class="ub-panel-title">UB 设置</span>
        <span class="ub-panel-hint">按住拖动</span>
      </div>
      <div class="ub-panel-body">
        <div class="cap-head">
          <span class="cap-label">总容量</span>
          <span class="cap-value">{{ capacityKb }}<small>KB</small></span>
        </div>

        <div class="cap-formula">
          Block 总数 n = <strong>{{ formatBlockCount(totalBlocks) }}</strong>
          <span class="cap-formula-sub">= {{ totalBlocks }} Block</span>
        </div>

        <div class="chip-grid" role="group" aria-label="芯片型号">
          <button
            v-for="chip in CHIP_PRESETS"
            :key="chip.id"
            class="chip-btn"
            :class="{ active: chip.id === chipId }"
            type="button"
            :aria-pressed="chip.id === chipId"
            @click="selectChip(chip.id)"
          >
            <span class="chip-name">{{ chip.label }}</span>
            <span class="chip-cap">{{ chip.capacityKb }} KB</span>
          </button>
        </div>
        <p class="chip-note">
          容量按芯片型号预设，当前 {{ currentChip.label }}：{{ capacityKb }} KB
        </p>

        <!-- 输入配置 -->
        <div class="input-section">
          <div class="input-section-head">
            <span class="input-section-title">输入配置</span>
            <span class="input-section-usage" :class="{ over: usedBytes > capacityKb * 1024 }">
              已用 {{ formatBlockCount(usedBlocks) }} / {{ formatBlockCount(totalBlocks) }} Block
            </span>
          </div>

          <div class="input-list">
            <div
              v-for="item in allocations"
              :key="item.id"
              class="input-row"
              :class="{ unallocated: item.overflow }"
            >
              <span class="input-swatch" :style="{ background: item.color }"></span>
              <div class="input-fields">
                <div class="input-line">
                  <input
                    v-model="item.source.name"
                    class="input-name"
                    type="text"
                    placeholder="输入名"
                    aria-label="输入名称"
                  />
                  <button
                    class="input-remove"
                    type="button"
                    :aria-label="`删除输入 ${item.name}`"
                    @click="removeInput(item.id)"
                  >
                    ×
                  </button>
                </div>
                <div class="input-line">
                  <select
                    v-model="item.source.type"
                    class="input-type"
                    aria-label="数据类型"
                  >
                    <option v-for="option in TYPE_OPTIONS" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                  <input
                    v-model.number="item.source.length"
                    class="input-length"
                    type="number"
                    min="1"
                    step="1"
                    aria-label="元素个数"
                    @change="normalizeLength(item.source)"
                  />
                </div>
                <input
                  v-model.number="item.source.length"
                  class="input-length-slider"
                  type="range"
                  min="1"
                  :max="maxLengthFor(item)"
                  step="1"
                  :style="{ '--slider-color': item.color }"
                  :aria-label="`${item.name} 元素个数`"
                  @wheel.prevent="onSliderWheel(item.source, $event)"
                />
                <div class="input-meta">
                  <span>{{ formatBytes(item.bytes) }}</span>
                  <span class="meta-arrow">→</span>
                  <span class="meta-blocks">
                    {{ formatBlockCount(item.blocks) }} Block
                  </span>
                  <span v-if="item.paddedBytes > item.bytes" class="meta-pad">
                    补齐到 {{ formatBytes(item.paddedBytes) }}
                  </span>
                  <span v-if="item.overflow" class="meta-over">超出 UB 容量</span>
                </div>
              </div>
            </div>
          </div>

          <button class="input-add" type="button" @click="addInput">
            + 添加输入
          </button>
        </div>
      </div>
    </aside>

    <div class="ub-legend" aria-label="冲突规则">
      <span class="ub-legend-title">冲突提示</span>
      <span class="rule-chip rule-bg">同一 Bank Group 内：读读 / 写写冲突</span>
      <span class="rule-chip rule-bank">同一 Bank 内：读写冲突</span>
    </div>

    <div
      class="ub-board-wrap"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
    >
      <div class="ub-board">
        <div class="bank-head">
          <span class="bg-spacer" aria-hidden="true"></span>
          <div class="bank-heads">
            <span
              v-for="slot in BANKS_PER_GROUP"
              :key="slot"
              class="bank-head-cell"
              :class="`bank-tone-${slot - 1}`"
            >
              <span class="bank-head-name">Bank {{ slot - 1 }}</span>
              <span class="bank-head-sub">{{ BLOCKS_PER_BANK }} Block × {{ BLOCK_BYTES }} B</span>
            </span>
          </div>
        </div>

        <div v-for="group in groups" :key="group.index" class="bg-row">
          <div class="bg-label">
            <span class="bg-name">BG {{ String(group.index).padStart(2, '0') }}</span>
            <span class="bg-sub">{{ group.startKb }}–{{ group.endKb }} KB</span>
          </div>
          <div class="bg-track">
            <div
              v-for="bank in group.banks"
              :key="bank.index"
              class="ub-bank"
              :class="`bank-tone-${bank.slot}`"
            >
              <div class="ub-bank-blocks">
                <span
                  v-for="block in bank.blocks"
                  :key="block"
                  class="ub-block"
                  :data-group="group.index"
                  :data-bank="bank.slot"
                  :data-block="block"
                ></span>
              </div>
              <div class="ub-bank-overlays">
                <span
                  v-for="overlay in overlaysByBank.get(`${group.index}-${bank.slot}`) || []"
                  :key="overlay.key"
                  class="ub-input-overlay"
                  :style="{
                    left: `${(overlay.startCol / BLOCKS_PER_BANK) * 100}%`,
                    width: `${(overlay.span / BLOCKS_PER_BANK) * 100}%`,
                    background: overlay.color,
                  }"
                  :data-input-id="overlay.inputId"
                  :data-group="group.index"
                  :data-bank="bank.slot"
                ></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="hovered"
      ref="tooltip"
      class="ub-tooltip"
      role="tooltip"
      @pointermove.stop
    >
      <template v-if="hovered.kind === 'input'">
        <div class="tip-head">
          <span class="tip-chip tip-input" :style="{ '--chip-color': hovered.color }">
            {{ hovered.name }}
          </span>
          <span class="tip-chip tip-type">{{ hovered.typeLabel }}</span>
        </div>
        <div class="tip-title">
          {{ hovered.name }} · {{ hovered.typeLabel }} × {{ hovered.length }}
        </div>
        <dl class="tip-rows">
          <div class="tip-row">
            <dt>输入名称</dt>
            <dd>{{ hovered.name }}</dd>
          </div>
          <div class="tip-row">
            <dt>类型</dt>
            <dd>{{ hovered.typeLabel }}（{{ hovered.typeBytes }} B / 元素）</dd>
          </div>
          <div class="tip-row">
            <dt>元素个数</dt>
            <dd>{{ hovered.length }}</dd>
          </div>
          <div class="tip-row">
            <dt>实际字节</dt>
            <dd>{{ formatBytes(hovered.bytes) }}</dd>
          </div>
          <div class="tip-row">
            <dt>占用 Block</dt>
            <dd>{{ formatBlockCount(hovered.blocks) }} 个（补齐到 {{ formatBytes(hovered.paddedBytes) }}）</dd>
          </div>
          <div class="tip-row">
            <dt>所在位置</dt>
            <dd>
              BG {{ String(hovered.bg).padStart(2, '0') }} · Bank {{ hovered.bankSlot }}
            </dd>
          </div>
          <div class="tip-row">
            <dt>UB 地址范围</dt>
            <dd class="mono">
              {{ hex(hovered.startBlock * BLOCK_BYTES, 5) }} –
              {{ hex((hovered.startBlock + hovered.blocks) * BLOCK_BYTES - 1, 5) }}
            </dd>
          </div>
        </dl>
      </template>

      <template v-else>
      <div class="tip-head">
        <span class="tip-chip tip-bg">BG {{ String(hovered.bg).padStart(2, '0') }}</span>
        <span class="tip-chip tip-bank">Bank {{ hovered.bankSlot }}</span>
        <span class="tip-chip tip-block">Block {{ hovered.block }}</span>
      </div>
      <div class="tip-title">
        第 {{ hovered.bg + 1 }} 组 · 组内第 {{ hovered.bankSlot + 1 }} 个 Bank · Bank 内第 {{ hovered.block + 1 }} 个 Block
      </div>
      <dl class="tip-rows">
        <div class="tip-row">
          <dt>所属 Bank Group</dt>
          <dd>第 {{ hovered.bg + 1 }} 组（全局编号 {{ hovered.bg }}）</dd>
        </div>
        <div class="tip-row">
          <dt>所属 Bank</dt>
          <dd>组内第 {{ hovered.bankSlot + 1 }} 个（全局第 {{ hovered.globalBank + 1 }} 个）</dd>
        </div>
        <div class="tip-row">
          <dt>所属 Block</dt>
          <dd>Bank 内第 {{ hovered.block + 1 }} 个（全局第 {{ hovered.globalBlockNo }} 个）</dd>
        </div>
        <div class="tip-row">
          <dt>地址范围</dt>
          <dd class="mono">{{ hex(hovered.start, 5) }} – {{ hex(hovered.end, 5) }}（{{ hovered.offsetKb }} KB 处）</dd>
        </div>
        <div class="tip-row">
          <dt>大小</dt>
          <dd>{{ BLOCK_BYTES }} B = {{ BLOCK_BYTES * 8 }} bit</dd>
        </div>
      </dl>
      <p class="tip-note">
        同 BG 内：读读 / 写写冲突；同 Bank 内：读写冲突
      </p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.ub-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 4px;
  padding-bottom: 40px;
}

/* ===== 悬浮设置面板 ===== */
.ub-panel {
  position: fixed;
  top: calc(var(--nav-height) + 28px);
  right: clamp(16px, 3vw, 32px);
  z-index: 200;
  width: 288px;
  max-width: calc(100vw - 24px);
  border: 1px solid rgba(148, 163, 184, 0.32);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 18px 40px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.06);
  backdrop-filter: blur(14px) saturate(140%);
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - var(--nav-height) - 48px);
  overflow: hidden;
}

.ub-panel.is-dragging {
  box-shadow: 0 24px 52px rgba(15, 23, 42, 0.24), 0 4px 12px rgba(15, 23, 42, 0.1);
  user-select: none;
}

.ub-panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  background: linear-gradient(100deg, rgba(37, 99, 235, 0.08), rgba(124, 58, 237, 0.08) 50%, rgba(219, 39, 119, 0.07));
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.ub-panel.is-dragging .ub-panel-head {
  cursor: grabbing;
}

.ub-panel-grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: 13px;
  line-height: 1;
  letter-spacing: -0.14em;
  user-select: none;
}

.ub-panel-title {
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.ub-panel-hint {
  margin-left: auto;
  color: var(--faint);
  font-size: 11px;
}

.ub-panel-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 14px 14px;
  overflow-y: auto;
}

.cap-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f5f7fc;
  border: 1px solid var(--line);
}

.cap-label {
  color: var(--muted);
  font-size: 12px;
}

.cap-value {
  color: var(--ink);
  font-size: 22px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.cap-value small {
  margin-left: 4px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}

.cap-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.cap-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--line-strong);
  border-radius: 9px;
  background: var(--surface);
  color: var(--ink);
  font-size: 18px;
  line-height: 1;
  transition: color 160ms ease, border-color 160ms ease, background 160ms ease, transform 120ms ease;
  flex-shrink: 0;
}

.cap-btn:hover:not(:disabled) {
  border-color: #6366f1;
  color: #4f46e5;
  background: #f5f7ff;
}

.cap-btn:active:not(:disabled) {
  transform: scale(0.94);
}

.cap-btn:disabled,
.cap-reset:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.cap-step {
  flex: 1;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.45;
  text-align: center;
}

.cap-slider {
  width: 100%;
  height: 4px;
  margin: 2px 0 0;
  appearance: none;
  -webkit-appearance: none;
  border-radius: 999px;
  background: linear-gradient(90deg, #5b76ff 0%, #9b7bf7 50%, #2bc4b6 100%);
  cursor: pointer;
}

.cap-slider::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 16px;
  height: 16px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #4f46e5;
  box-shadow: 0 2px 6px rgba(79, 70, 229, 0.4);
  transition: transform 120ms ease;
}

.cap-slider::-webkit-slider-thumb:hover {
  transform: scale(1.12);
}

.cap-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #4f46e5;
  box-shadow: 0 2px 6px rgba(79, 70, 229, 0.4);
}

.cap-slider:focus-visible {
  outline: 2px solid #6366f1;
  outline-offset: 4px;
}

.cap-scale {
  display: flex;
  justify-content: space-between;
  gap: 6px;
  color: var(--faint);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}


.chip-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.chip-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: #f8fafd;
  text-align: left;
  cursor: pointer;
  transition: border-color 150ms ease, background 150ms ease, box-shadow 150ms ease;
}

.chip-btn:hover {
  border-color: var(--line-strong);
  background: #ffffff;
}

.chip-btn.active {
  border-color: #6366f1;
  background: linear-gradient(140deg, rgba(99, 102, 241, 0.1), rgba(45, 212, 191, 0.08));
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.14);
}

.chip-name {
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.chip-cap {
  color: var(--muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.chip-btn.active .chip-name { color: #4338ca; }

.chip-note {
  margin: -4px 0 0;
  color: var(--faint);
  font-size: 10.5px;
  line-height: 1.5;
}

.cap-reset {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  transition: color 160ms ease, border-color 160ms ease, background 160ms ease;
}

.cap-reset:hover:not(:disabled) {
  border-color: var(--line-strong);
  background: var(--surface-raised);
  color: var(--ink);
}


.cap-formula {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 6px;
  padding: 8px 10px;
  border: 1px dashed var(--line-strong);
  border-radius: 9px;
  background: #fbfcff;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.5;
}

.cap-formula strong {
  color: #4f46e5;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
  letter-spacing: 0.01em;
}

.cap-formula-sub {
  color: var(--faint);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

/* ===== 输入配置 ===== */
.input-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.input-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.input-section-title {
  color: var(--ink);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.input-section-usage {
  color: var(--faint);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.input-section-usage.over {
  color: #dc2626;
  font-weight: 600;
}

.input-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.input-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #f8fafd;
  transition: border-color 150ms ease, background 150ms ease;
}

.input-row:hover {
  border-color: var(--line-strong);
  background: #ffffff;
}

.input-row.unallocated {
  border-color: #fecaca;
  background: #fef2f2;
}

.input-swatch {
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  margin-top: 5px;
  border-radius: 3px;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.9), 0 1px 3px rgba(15, 23, 42, 0.2);
}

.input-fields {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.input-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.input-name,
.input-type,
.input-length {
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #ffffff;
  color: var(--ink);
  font-size: 11.5px;
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.input-name:focus,
.input-type:focus,
.input-length:focus {
  border-color: #6366f1;
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.14);
}

.input-name {
  flex: 1;
  min-width: 0;
}

.input-type {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.input-length {
  width: 66px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.input-remove {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--faint);
  font-size: 14px;
  line-height: 1;
  transition: color 150ms ease, background 150ms ease;
}

.input-remove:hover {
  background: rgba(220, 38, 38, 0.08);
  color: #dc2626;
}


.input-length-slider {
  width: 100%;
  height: 4px;
  margin: 2px 0;
  appearance: none;
  -webkit-appearance: none;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    var(--slider-color, #6366f1) 0%,
    color-mix(in srgb, var(--slider-color, #6366f1) 55%, #ffffff) 100%
  );
  cursor: pointer;
}

.input-length-slider::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 13px;
  height: 13px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: var(--slider-color, #4f46e5);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
  transition: transform 120ms ease;
}

.input-length-slider::-webkit-slider-thumb:hover {
  transform: scale(1.15);
}

.input-length-slider::-moz-range-thumb {
  width: 11px;
  height: 11px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: var(--slider-color, #4f46e5);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.28);
}

.input-length-slider:focus-visible {
  outline: 2px solid var(--slider-color, #6366f1);
  outline-offset: 3px;
}

.input-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  color: var(--muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}

.meta-arrow {
  color: var(--faint);
}

.meta-blocks {
  color: var(--ink-secondary);
  font-weight: 600;
}

.meta-pad {
  color: var(--faint);
}

.meta-over {
  color: #dc2626;
  font-weight: 600;
}

.input-add {
  width: 100%;
  padding: 7px 10px;
  border: 1px dashed var(--line-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  transition: color 150ms ease, border-color 150ms ease, background 150ms ease;
}

.input-add:hover {
  border-color: #6366f1;
  background: #f5f7ff;
  color: #4f46e5;
}

/* ===== Legend ===== */
.ub-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}

.ub-legend-title {
  margin-right: 2px;
  color: var(--faint);
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.rule-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 1.4;
}

.rule-chip::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.rule-bg {
  background: #eef2ff;
  color: #4338ca;
  border: 1px solid #e0e7ff;
}
.rule-bg::before { background: #6366f1; }

.rule-bank {
  background: #ecfdf5;
  color: #0f766e;
  border: 1px solid #d1fae5;
}
.rule-bank::before { background: #14b8a6; }

/* ===== Board ===== */
.ub-board-wrap {
  overflow-x: auto;
  padding: 18px 20px 20px;
  border: 1px solid var(--line);
  border-radius: var(--card-radius);
  background: rgba(255, 255, 255, 0.86);
  box-shadow: 0 1px 2px rgba(24, 28, 37, 0.04), 0 8px 24px rgba(24, 28, 37, 0.05);
}

.ub-board {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 800px;
}

.bank-head,
.bg-row {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}

.bg-spacer {
  display: block;
}

.bank-heads {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.bank-head-cell {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px 4px;
  color: var(--muted);
  border-bottom: 1px solid var(--line);
}

.bank-head-name {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.bank-head-sub {
  color: var(--faint);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

/* 三个 Bank 的固定配色：蓝 / 紫 / 青 */
.bank-tone-0 { --tone-a: #5b76ff; --tone-b: #4059d6; --tone-glow: rgba(91, 118, 255, 0.35); }
.bank-tone-1 { --tone-a: #9b7bf7; --tone-b: #7b56e0; --tone-glow: rgba(155, 123, 247, 0.35); }
.bank-tone-2 { --tone-a: #2bc4b6; --tone-b: #109c91; --tone-glow: rgba(43, 196, 182, 0.35); }

.bank-head-cell::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: var(--tone-a);
  align-self: center;
  flex-shrink: 0;
}

.bank-head-cell > .bank-head-name { margin-right: auto; }

.bg-label {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 5px 9px;
  border-radius: 7px;
  background: #f3f5fa;
  border: 1px solid #e8ecf5;
  line-height: 1.25;
}

.bg-name {
  color: var(--ink);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.bg-sub {
  color: var(--faint);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bg-track {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.ub-bank {
  position: relative;
  height: 22px;
  padding: 3px;
  border-radius: 5px;
  background: #f1f4fb;
  box-shadow: inset 0 1px 2px rgba(24, 28, 37, 0.06);
}

.ub-bank-blocks {
  display: grid;
  grid-template-columns: repeat(128, minmax(0, 1fr));
  gap: 1px;
  width: 100%;
  height: 100%;
}

.ub-bank-overlays {
  position: absolute;
  inset: 3px;
  pointer-events: none;
}

.ub-input-overlay {
  position: absolute;
  top: 0;
  bottom: 0;
  min-width: 1px;
  pointer-events: auto;
  cursor: pointer;
}

.ub-block {
  position: relative;
  display: block;
  height: 100%;
  min-width: 1px;
  border-radius: 1px;
  background: var(--tone-a);
  transition: transform 120ms ease, box-shadow 120ms ease, background 120ms ease;
}

/* 明暗小纹理，便于分辨单个 Block */
.ub-block:nth-child(4n + 3),
.ub-block:nth-child(4n + 4) {
  background: var(--tone-b);
}

.ub-block:hover {
  z-index: 3;
  background: #111827;
  box-shadow: 0 0 0 1px #fff, 0 0 0 2px #111827, 0 0 10px 2px var(--tone-glow);
  transform: scale(1.9, 1.5);
}

/* ===== Tooltip ===== */
.ub-tooltip {
  position: fixed;
  z-index: 300;
  width: 312px;
  padding: 14px 16px 12px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.97);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
  pointer-events: none;
  animation: tip-in 120ms ease-out;
}

@keyframes tip-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

.tip-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.tip-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.tip-bg { background: #eef2ff; color: #4338ca; }
.tip-bank { background: #f5f3ff; color: #6d28d9; }
.tip-block { background: #ecfdf5; color: #0f766e; }
.tip-type { background: #f1f5f9; color: #475569; }
.tip-input {
  background: color-mix(in srgb, var(--chip-color) 18%, #ffffff);
  color: color-mix(in srgb, var(--chip-color) 72%, #111827);
}

.tip-title {
  margin-bottom: 10px;
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
}

.tip-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.tip-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}

.tip-row dt {
  flex-shrink: 0;
  color: var(--faint);
}

.tip-row dd {
  margin: 0;
  color: var(--ink-secondary);
  text-align: right;
}

.tip-row dd.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
}

.tip-note {
  margin: 10px 0 0;
  padding: 7px 9px;
  border-radius: 7px;
  background: #f8fafc;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.5;
}

@media (max-width: 768px) {
  .ub-panel {
    top: calc(var(--nav-height) + 16px);
    right: 12px;
    width: 264px;
  }
  .ub-board-wrap {
    padding: 14px 12px 16px;
    border-radius: 12px;
  }
  .ub-board {
    min-width: 720px;
  }
}
</style>
