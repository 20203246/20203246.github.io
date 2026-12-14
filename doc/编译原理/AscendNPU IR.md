---
title: AscendNPU IR 文档
date: 2026-12-12
description: AscendNPU IR
tags:
  - 编译原理
---

# 架构设计

## 目标设计

毕昇编译器 AscendNPU IR是基于 MLIR 昇腾构建的昇腾硬件高层抽象表达。

![架构](../images/AscendNPU%20IR%20架构.png)

**自下而上** 把 底层指令 → 核内资源 → 核间资源 → SoC 资源 一层层抽象出来。

关键在“分层解耦、开源开放”：生态和第三方框架可以自己挑**停在哪一层**。

## 逻辑架构

自研了五个方言(Dialect)：
1. HFusion 管跟硬件无关的优化
2. HIVM 管跟硬件死磕
3. HACC 管异构硬件怎么表达
4. Annotation 和 Scope 只负责贴便利贴(compiler hint)

![](../images/方言分层.png)

### HFusion 方言(Hybrid Fusion)

它是 MLIR 社区 Linalg 方言的“扩展集”，继承了 Linalg 所有的 operations，同时增加了自己的 operations。

> 关键：它只处理 named operations(有名字的算子)因为这些算子的高层语义还完整保留着，如果全变成匿名泛型算子例如linalg.generic这种要自己根据算法具体流程传入参数的，语义就丢失了。

三层能力：
1. 转换层——目前能接 Arith、Math、Torch等方言的关键算子，后面对接范围还会继续扩展
2. 预处理——化简 Tensor表达式、把BF16/Bool这类类型合理化、实现那些需要多个算子拼起来的复杂算子(也就是常见的device 函数的优化)。
3. 融合处理——自动把一串算子融合成一个 Device Kernel，同时生成 Host 侧的 Tiling 函数。(Tiling: 把大矩阵切成芯片能一次处理的小块，Host 侧那个函数就是算的怎么切)

### HIVM 方言(Hybrid ISA Virtual Machine)
一个“虚拟的指令集机器”，专门负责抽象昇腾的计算、搬运、同步。它提供 Tile 级 Operation：不管 Tensor/Memref 是几维、多大，都能直接操作。

优化三层：
1. CV 核映射编译——昇腾是 CV 分离架构：cube 核(AIC)管矩阵乘，vector 核(AIV)管逐元素运算。一个 MixKernel 里两种操作都有，编译器需要分析 cube 和 vector 之间的数据依赖，在依赖处插入 store/load 让两个核通过全局内存交换数据，然后算出中间交换需要多大的 workspace，再生成 Host 侧推导这个大小的函数，再在有依赖的地方插核间同步保证先后顺序，最后把 MixKernel 拆成独立的 AIC 函数和 AIV 函数。性能上还有两个优化手段：CVPipeline 调整 Cube 和 Vector 代码的顺序，让两条核流水并行；AutoSubTiling 实现 CV 按 1:2配比切分。
2. 核内片上内存映射——自动推导片上内存要多少、数据该用什么格式、访存怎么对齐、临时空间怎么申请、地址怎么分配。根据真实硬件来。
3. 核内处理单元映射——多级流水，自动插入同步操作等。

## Ascend 950PR & 950DT的新特性和 IR

950 系列继承了 310B 芯片的 RegBase(以寄存器为中心)编程模型[少搬内存一趟相比 Memory-based 模型]，多了四处变化。
1. 多了寄存器层
2. Cube 与 Vector 核之间加了数据通路
3. 加了 Warp Scheduler 之类组件，带来 SIMT 能力
4. 加入 ND-DMA 等新指令

IR 中：HIVM 为这些新硬件提供了支持(Arith、Vector 方言支持计算类与约束类 Op)；纯 SIMD 路线增加了 VF 融合、向量化、掩码优化、Combine 优化；新增纯 SIMT 编译支持，把社区的 TritonGPU 方言接到 HIVM，并针对昇腾做了 Layout 优化、共享内存分配、核心指令映射；最后还支持 SIMD/SIMT 混合编译。

## 如何与MLIR社区共存？
MLIR 原生社区的代码作为**第三方**引进来的。

目录三个
1. bishengir(AscendNPU IR本体的实现)
2. build-tools(build.sh等构建脚本)
3. third-party(llvm-project用 Ascend 维护分支 Ascend/AscendNPU-IR/llvmorg-19.1.7, torch-mlir用 Ascend/AscendNPU-IR/main-20250716，shmem)

