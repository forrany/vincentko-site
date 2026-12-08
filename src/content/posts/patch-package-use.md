---
title: patch-package:轻松修改第三方 npm 包的终极利器
slug: patch-package-use
publishedAt: 2024-03-15T10:14:00Z
updatedAt: 2024-03-15T10:19:54.422898681Z
summary: 当需要快速修复第三方npm模块中的bug或添加缺失功能时,patch-package是救星。本文展示简单、有效的方式来修补依赖项,确保你的应用顺利运行。
tags:
  - Node.js
  - patch-package
category: 前端
cover: https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/20240315182054.png/blogImg?imageMogr2/format/webp
lang: zh
draft: false
categories:
  - 前端
  - 笔记
---

# patch-package:轻松修改第三方 npm 包的终极利器

> 当需要快速修复第三方npm模块中的bug或添加缺失功能时,patch-package是救星。本文展示简单、有效的方式来修补依赖项,确保你的应用顺利运行。

开发过程中，常常会依赖众多第三方 npm 包来加速开发进程。然而,有时这些包可能存在 bug 或无法完全满足我的需求，就需要对第三方依赖进行修改，但是单这种修改方式不具有持续性，重新安装依赖或者换个环境就会失效，如何才能长久保持代码修改？ `patch-package` 就是解决这种场景的利器。

### 用法

`patch-package` 是一个非常实用的 Node.js 工具，它允许开发者对 `node_modules` 中的包进行修改，并将这些修改应用到项目中而无需等待这些包的官方更新。这在面对某些 bug 或需要紧急修复时尤其有用，允许开发者快速地在本地修复第三方库的问题，然后通过补丁的形式将这些修复保留在代码库中。

使用 `patch-package` 通常涉及以下几个步骤：

1. **安装**
   首先，需要安装 `patch-package`。通常，它会作为开发依赖被添加到项目中。

```bash
  npm install patch-package --save-dev
  # 或者使用yarn
  yarn add patch-package --dev
```

2. **修改第三方库**
   接下来，在 `node_modules` 目录找到需要修改的包，然后直接修改源代码。修改完成后，确保在本地测试这些更改确实解决了问题。
3. **创建补丁**
   使用 `patch-package` 创建一个包含你所做更改的补丁文件。

   ```bash
   npx patch-package package-name
   ```

   将 `package-name` 替换为你修改的包的名称。这会在项目的根目录下的 `patches/` 文件夹中创建一个对应的补丁文件。
4. **应用补丁**
   为了确保在每次安装或更新 `node_modules` 后都自动应用这个补丁，在 `package.json` 中添加一个 postinstall 脚本：

   ```json
   "scripts": {
     "postinstall": "patch-package"
   }
   ```

   这样，每当运行 `npm install` 或 `yarn` 时，`patch-package` 都会自动应用在 `patches/` 目录下找到的所有补丁。

### 权宜之策

业务开发迭代速度快，对不满足需求的第三方包打补丁只是权宜之策，因此应该积极跟踪官方的修复和维护，这里对需要注意的内容做一些提醒和说明：

* 通过 `patch-package` 进行的修改只适合作为临时解决方案。如果可能，应总是向相应的包维护者提交问题报告或拉取请求，以便将这些更改集成到官方发布中。
* 使用补丁时务必留意包的版本更新，新版本可能已经解决了你通过补丁修复的问题，或者补丁可能与新版本不兼容。
