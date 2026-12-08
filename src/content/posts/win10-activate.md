---
title: Win10 专业版命令行激活(内附Win11专业版在线激活）
slug: win10-activate
publishedAt: 2022-01-15T07:29:13Z
updatedAt: 2023-11-06T13:06:21.505874388Z
summary: 解决WIN10激活遇到运行slui.exe问题
tags:
  - win10
category: 科技玩家
cover: https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com//halo/image_1642923495803.png?imageMogr2/format/webp
lang: zh
draft: false
---

> Win11发布后，很快就尝试投入了Win11怀抱，激活方法[点击这里](https://www.orcy.net.cn/1802.html)

以下是正文内容
<span class="joe_lamp"></span>

> 按照网上说的方法进行激活，提示“在运行Microsoft Windows 非核心版本的计算机上，运行slui.exe”...

## 问题


在虚拟机上装了win10的系统，并根据网上提供的方法进行激活(WIN10专业版)：

```bash
slmgr /ipk W269N-WFGWX-YVC9B-4J6C9-T83GX
slmgr /skms kms.03k.org
slmgr /ato
```

 但是到了最后一步，提示

![image-20210428185455692](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20210428185455692.png)



又找了方法，这里做一下记录。



## 解决

解决方式其实与激活一样，只是多了一步卸载秘钥，具体做法如下


1. 卸载秘钥` slmgr.vbs /upk`

弹出窗口显未“已成功卸载了产品密钥”

2. 重新激活，以下是成功激活的命令（WIN10专业版）

```bash
slmgr /ipk W269N-WFGWX-YVC9B-4J6C9-T83GX
slmgr /skms kms.03k.org
slmgr /ato
```

Win10企业版用户：
```bash
slmgr /ipk NPPR9-FWDCX-D2C8J-H872K-2YT43
slmgr /skms kms.03k.org
slmgr /ato
```

Win10 家庭版用户：
```bash
slmgr /ipk TX9XD-98N7V-6WMQ6-BX7FG-H8Q99
slmgr /skms kms.03k.org
slmgr /ato
```

