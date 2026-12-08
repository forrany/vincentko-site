---
title: OnePlus 7 Pro 刷KOSP教程
slug: kosp
publishedAt: 2022-03-30T14:19:00Z
updatedAt: 2023-07-10T08:38:21.654728574Z
summary: KOSP是个小众、高颜值的类原生系统，目前已经更新到2.5版本，且该系统仅针对一加7、7Pro、7T以及7TPro四台设备。本篇主要对onePlus7pro 刷入KOSP进行记录，包含了fastboot的安装，和使用fastboot刷入KOSP的教程。
tags:
  - 刷机
category: 折腾
cover: https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com//halo/image_1648652221716.png?imageMogr2/format/webp
lang: zh
draft: false
---

## 所需工具
- PC或Mac一台
- 一加手机（已解锁BootLoader）
- USB连接线

## 什么是KOSP

KOSP是个小众、高颜值的类原生系统，目前已经更新到2.5版本，且该系统仅针对一加7、7Pro、7T以及7TPro四台设备。

我手上的一加7是19年首发购入的，自从官方放弃了系统更新之后，手机没有一个稳定、好用的系统：发热严重、掉电快等等问题让我不堪其扰。但是刷了KOSP，那种流畅、细腻真的让我的小7重换新生，最重要的是，续航也满足了我轻度使用一天的需求。

先放几张美图

<img src="https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/4e714b601c0d0cf63d0b308fcff97035.jpg?imageMogr2/format/webp" width="200" style="display: inline-block;" />


<img src="https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/99f3778ef693429c124d885a2fd042bc.jpg?imageMogr2/format/webp" width="200" style="display: inline-block"/>

## 安装教程
> 需要注意，手机必须解锁BootLoader，如果完全解锁BootLoader请自行查找相关资料，学习刷机最基本的知识

KOSP有多重安装方法，这里只教官方推荐的方法，即fastboot刷入的方式，需要手头有台电脑，Mac或者Windows都可以。

### fastboot
> fastboot是开发Android时常用的工具，本篇使用fastboot进行刷机，其实只使用了一条指令，非常简单。

fastboot刷入KOSP的方式也是KOSP官方推荐的方法，刷机老鸟可以忽略，如果本机未安装fastboot或没有使用过，首先需要安装工具。

#### Windows安装
1.  从[此处](https://developer.android.com/studio/releases/platform-tools)从 Google 下载最新的“平台工具”（ADB 和 fastboot 驱动程序）。
2.  提取文件的内容。您将获得一个名为“平台工具”的文件夹。因此，这是您拥有 adb.exe 和 fastboot.exe 等文件的文件夹。
3.  **将所需文件复制**到此文件夹中。但是，如果不需要文件，则只需忽略此步骤。
4.  现在，使用 shift+右键单击技巧在此处打开 PowerShell 窗口或命令窗口。  
![image](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com//halo/image_1648693152080.png?imageMogr2/format/webp)
5.  运行命令。  
    **注意：**如果**在 PowerShell window 中出现错误**，请务必在命令前添加 .\\ ，不要有任何空格。（adb 设备将是 .\\adb 设备）。

就这样。其实就是这么简单！
#### Mac安装
##### Homebrew安装

首先，你的Mac要先安装 [Homebrew](https://brew.sh/)，一个包管理工具。

command+空格呼出spotlight并搜索Terminal.app或者终端，打开终端，并输入

```bash
brew install android-platform-tools --cask
```

如果出现下图并出现`🍺android-platform-tools was successfully installed`字样，则工具包安装完成。

##### 确认工具安装情况

使用`adb`或者`fastboot --version`来确认安装情况

![](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/20220322102516.png?imageMogr2/format/webp)


### 刷KOSP系统

首先点击下方按钮，下载相应的ROM，这是官方发布的通道

[1.百度网盘下载 密码: imvk](https://pan.baidu.com/s/12-vK3oBwLjiCIQMpkCpI4w?pwd=imvk)

[2.Gdrive下载](https://downloads.kosp.workers.dev/0:/A12/guacamole/)


> 注意区分每个版本至少有两个文件，注意区分：
> 1、-img.zip的ROM包是带boot.img镜像的包，如果是第一次刷入，使用这个包
> 2、 -zip全量包用于版本升级
> 3、 从2.5版本开始，支持增量包升级，包含`incremental`字段的包

#### 首次安装KOSP系统

首次安装，下载带boot镜像的ROM包，即以-img.zip结尾的，按照以下步骤刷入：

- USB连接手机和电脑，电脑打开fastboot工具
- 重启手机至fastboot模式
- 在fastboot中输入以下命令
```终端
fastboot update --skip-reboot --skip-secondary zipname
```
注意：zipname是你的包名，要是用绝对路径
- 刷完后重启至recover模式
- 在recover模式中恢复出厂设置(Factory reset)
- 重启系统

#### 系统升级
> Root后只能通过全量更新，不可以使用增量更新

推荐使用KOSP的系统更新器进行更新

刷入KOSP系统后，可以在 设置 => 系统 => KOSP更新中进行系统更新(首次进入需要先设置一个放置ROM位置)

- 打开KOSP升级器
- 如果有条件可以直接OTA升级，检查更新后下载ROM升级；否则的话，从上面网盘下载`.zip`的ROM，放入手机存储
- 安装更新
- 如果已经Root，直接重启会丢Root，需要重启至recover模式刷入boot.img（上面链接也有每个版本的boot.img）
- 重启

