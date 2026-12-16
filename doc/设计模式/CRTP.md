---
title: CRTP
date: 2026-12-16
description: CRTP（奇异递归模板模式）
tags:
  - 设计模式
  - C++
---

# CRTP
CRTP(奇异递归模板模式)：派生类把自己作为模板参数传给基类

Curiously Recurring Template Pattern

```cpp
// Derived: Base<Derived>

template<typename DerivedT>
class Base {
    static StringRef name() {
        /**
         * 好处：编译期就可以利用模板调用派生类的函数
         * 无需vtable、可内联
         */
        return getTypeName<DerivedT>();
    }
};

```
