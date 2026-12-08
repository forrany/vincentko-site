---
title: Linux中查看端口被占用情况，并结束端口占用的程序
slug: linux-lsof-command
publishedAt: 2023-03-12T09:36:43.458Z
updatedAt: 2023-05-24T13:47:35.436475735Z
summary: 在开发过程中，经常会遇到启动服务提示端口被占用的情况，可用通过`lsof` 以及 `kill`命令来达到目的
tags:
  - linux
category: 笔记
cover: https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com//halo/5ee2829c859160633d00c58d556e59a6.png?imageMogr2/format/webp
lang: zh
draft: false
---



> 在开发过程中，经常会遇到启动服务提示端口被占用的情况，为此我们可以如下操作

### 1. 查看端口占用情况
```bash
$ lsof -i:3000

控制台列出端口占用情况
COMMAND  PID  USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME
node    1863 stone   16u  IPv6 0x234a5f018cb7e84d      0t0  TCP *:hbci (LISTEN)

```

> 为了快速帮助记忆`lsof`命令，最好了解其含义，即`list open files`， 在很多类Unix系统中都可以使用该命令来查看所有打开的文件和进程。

### 2. `kill`命令来杀死进程

上方`PID`表示的就是`进程ID`，我们可以通过以下命令关闭该进程

```bash
kill -9 1863
```