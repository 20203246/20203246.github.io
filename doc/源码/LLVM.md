---
title: LLVM 源码
date: 2026-12-18
description: LLVM API 源码
tags:
  - LLVM
  - C++
---

# make_early_inc_range 源码

增强 for 循环会将其展开为 begin 和 end 的循环，在循环中对于当前的迭代器需要先使用 * 来解引用，然后迭代器利用 ++ 跳转到下一个元素

但是若在循环中删除当前节点，it 指向的节点会变成悬空指针，++ 操作将导致运行错误。

```cpp
/**
 * 核心：operator* 先自增迭代器（指向下一个），再解引用旧位置返回当前值。
 * 这样循环体里删除当前节点后，迭代器已经安全地指向下一个元素。
 *
 * operator++ 是空操作，因为位置在 operator* 里已经挪过了。
 * 但 range-based for 要求有 ++，所以保留形式调用。
 *
 * this->I 是底层迭代器（由 iterator_adaptor_base 提供）。
 * early_inc_iterator_impl 重写了 * 和 ++，实现"提前自增"语义。
 */
decltype(*std::declval<WrappedIteratorT>()) operator*() {
#if LLVM_ENABLE_ABI_BREAKING_CHECKS
    assert(!IsEarlyIncremented && "Cannot dereference twice!");
    IsEarlyIncremented = true;
#endif
    return *(this->I)++;
}

using BaseT::operator++;
early_inc_iterator_impl &operator++() {
#if LLVM_ENABLE_ABI_BREAKING_CHECKS
  assert(IsEarlyIncremented && "Cannot increment before dereferencing!");
  IsEarlyIncremented = false;
#endif
  return *this;
}
```