---
title: LLVM代码使用总结
date: 2026-12-15
description: LLVM
tags:
  - 编译原理
---

# 总结

写了一个可执行文件，用 LLVM 的头文件读 IR、遍历、打印统计（形态一）。
又写了一个动态库，导出 llvmGetPassPluginInfo，opt 加载它时拿到注册回调；opt 解析 -passes= 时遇到不认识的名字，就按顺序问每个插件的回调；插件的回调认出 inst-count，就往 FunctionPassManager 里加了一个 pass。真正运行时，FPM 依次调用每个 pass 的 run。
插件不链接 LLVM 库，因为符号由 opt 进程提供；独立工具必须链接，因为它自己就是进程。

## 库模式

```llvm
define i32 @add(i32 %a, i32 %b) {
entry:
  %r = add i32 %a, %b
  ret i32 %r
}

define i32 @sum_to(i32 %n) {
entry:
  br label %loop

loop:
  %i = phi i32 [ 1, %entry ], [ %i.next, %body ]
  %s = phi i32 [ 0, %entry ], [ %s.next, %body ]
  %cmp = icmp sle i32 %i, %n
  br i1 %cmp, label %body, label %exit

body:
  %s.next = add i32 %s, %i
  %i.next = add i32 %i, 1
  br label %loop

exit:
  ret i32 %s
}
```

```cpp
#include "llvm/IR/LLVMContext.h"
#include "llvm/IR/Module.h"
#include "llvm/IRReader/IRReader.h"
#include "llvm/Support/SourceMgr.h"
#include "llvm/Support/raw_ostream.h"
#include <memory>

int main(int argc, char **argv) {
  // ...
  // 利用 llvm 库读取解析文件
  llvm::LLVMContext Ctx;
  llvm::SMDiagnostic Err;
  std::unique_ptr<llvm::Module> M = llvm::parseIRFile(argv[1], Err, Ctx);
  if (!M) {
    Err.print(argv[0], llvm::errs());
    return 1;
  }
  mystats::printModuleStats(llvm::outs(), *M);
  return 0;
}

void mystats::printModuleStats(raw_ostream &OS, const Module &M) {
  unsigned Defined = 0;
  for (const Function &F: M) {
    if (F.isDeclaration()) {
      continue;
    }
    // ---继续统计---
    for (const BasicBlock &BB: F) {
      for (const Instruction &I: BB) {
        // 使用 isa 判断指令类型
        if (isa<...>(I)) {
          ...
        }
      }
    }
    // ---  end  ---
    ++Defined;
  }
  OS << "Functions defined: " << Defined << "\n";
}
```

## 插件/框架模式

固定写法
```cpp
extern "C" LLVM_ATTRIBUTE_WEAK 
::llvm::PassPluginLibraryInfo llvmGetPassPluginInfo() {
  return getInstCountPluginInfo();
}
```

传递给框架的信息
```cpp
struct PassPluginLibraryInfo {
  uint32_t APIVersion;
  /// A meaningful name of the plugin. -plugin-arg=<PluginName>,<arg> passes
  /// <arg> to the plugin with this name.
  const char *PluginName;
  /// The version of the plugin.
  const char *PluginVersion;

  /// The callback for registering plugin passes with a \c PassBuilder
  /// instance
  void (*RegisterPassBuilderCallbacks)(PassBuilder &) = nullptr;
};
```

```cpp
/**
 * 框架对 -passes= 中的名字做预处理时，会遍历所有内建和外部插件的回调，
 * 某个插件回调匹配到 Name 并返回 true 后，框架停止继续询问。
 * 具体的 addPass 由插件回调自行调用 FPM.addPass(InstCountPass()) 完成。
 */
static PassPluginLibraryInfo getInstCountPluginInfo() {
  return {LLVM_PLUGIN_API_VERSION, "InstCount", LLVM_VERSION_STRING,
          [](PassBuilder &PB) {
            PB.registerPipelineParsingCallback(
                [](StringRef Name, FunctionPassManager &FPM,
                   ArrayRef<PassBuilder::PipelineElement>) {
                  if (Name == "inst-count") {
                    FPM.addPass(InstCountPass());
                    return true;
                  }
                  return false;
                });
          }};
}
```

## 代码执行

```shell
llvm-project/build/bin/opt -load-pass-plugin=./InstCount.so -passes='inst-count' -disable-output ../test/sample.ll

-load-pass-plugin=...  加载自定义的 .so 插件文件
-passes=...             指定要运行的 pass，多个以逗号分隔
```

## 混合流水线

`opt -load-pass-plugin=./build/InstCount.so -passes='remove-unused-decls,inst-count' ...`

其中remove-unused-decls是 Module 级，inst-count是 function 级别，于是整个-passes字符串被当做模块流水线被解析，会报错unknown module pass 'inst-count'

修改代码如下，加一个 function 适配器

`opt -load-pass-plugin=./build/InstCount.so -passes='remove-unused-decls,function(inst-count),remove-unused-decls' ...`

### function适配器

