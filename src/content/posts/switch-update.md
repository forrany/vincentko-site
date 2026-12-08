---
title: 【保姆级】保留数据 Switch 系统升级教程
slug: switch-update
publishedAt: 2024-03-09T03:29:00Z
updatedAt: 2024-03-26T02:17:15.973388050Z
summary: 更新大气层和升级 Switch 系统是两步，因为大气层向下兼容，所以先更新大气层，再升级 Switch 系统。 Switch 有真实系统和虚拟系统，真实系统是进真实正版系统联网升级，虚拟破解系统才是用 Daybreak 离线升级。只有单系统的 Switch，进真实破解系统 Daybreak 离线升级
tags:
  - switch
category: 折腾
cover: https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/202403091135555.png/blogImg?imageMogr2/format/webp
lang: zh
draft: false
---

更新大气层和升级 Switch 系统是两步，因为大气层向下兼容，所以先更新大气层，再升级 Switch 系统。

Switch 有真实系统和虚拟系统，真实系统是进真实正版系统联网升级，虚拟破解系统才是用 Daybreak 离线升级。只有单系统的 Switch，进真实破解系统 Daybreak 离线升级。

系统离线升级包和大气层整合包这两样通用所有 Switch，不区分续航，非续航，OLED 等型号

> 大气层升级主要为适配 switch 最新的系统，而升级 switch 系统主要是因为一些新游戏对系统最低版本有要求。因此，如果所有想要玩的游戏都可以正常游玩是没有必要升级的，毕竟任何**折腾机器的行为都是有风险的**。

本文主要对大气层双系统进行升级过程进行记录和说明，主要是大气层和虚拟系统的升级。真实系统可以在更新大气层后，直接使用正版的升级系统升级即可。

截止 2024 年 3 月 8 日，大气层最新版 1.6.2 支持 switch 系统 17.01。

接下来开始**备份**和**升级**

## Part1 备份

理论上升级大气层和虚拟系统是不会破坏存档和数据的，但是为保险起见，还是可以先对重要内容进行备份。

需要注意备份的清单主要包括：

- 存档
- 金手指以及汉化补丁

其中，存档推荐使用 `jskv` 工具，备份后备份存档会存储在 `SD:\jksv` 目录；金手指以及汉化补丁一般在大气层的 contents 文件夹下 `SD:\atmosphere\contents`。

## Part2 升级

### 更新整合包

1. 删除旧数据

为防止新旧整合包之间的冲突以及插件问题，建议把旧整合包的内容全部删除。即将 SD 卡中，除 `emuMMC` 和 `Nintendo` 文件夹全部删除，其中 `emuMMC` 是虚拟系统的数据；`Nintendo` 是正版系统的数据。

![image-20240309105217445](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20240309105217445.png?imageMogr2/format/webp)

2. 更新大气层整合包

可以在 [这里](https://github.com/AK478BB/AK-Atmosphere) 下载 AK 的整合包，下载后解压，并将解压后的整合包复制到 SD 卡中。

建议同时将新版本的 Switch 固件也复制到 SD 卡中，方便一会进入系统后，直接升级系统。最新版的系统可在下面列表下载：

- [Switch Firmware 17.0.1.rar (大气层1.6.2) | 百度云](https://pan.baidu.com/s/1UlnbZu5pgcZ01rU9SenFmg?pwd=hd7k)
- [Switch Firmware 17.0.1.rar (大气层1.6.2) | Github](https://github.com/THZoria/NX_Firmware/releases)

> 注意下载后的系统包是压缩文件，需要解压后，以文件夹的形式放在 SD 卡中

![image-20240309111005509](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20240309111005509.png?imageMogr2/format/webp)

3. 拔出内存卡，插入 switch 并开机

安全弹出内存卡后，将内存卡插入 switch，并开机（如果是软破系统需要短接引导进入，与之前进入 hekate 的方式一致），点击启动进入虚拟系统，准备升级 switch 系统。

<img src="https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20240309111443866.png?imageMogr2/format/webp" alt="image-20240309111443866" style="zoom:50%;" />

至此，就完成了大气层整合包的更新。

### 更新 Switch 系统

进入系统后，点击相册，点击 Daybreak，进入 Daybreak 后，点击 `Install` 按钮，并选择之前放置在 SD 卡中的系统固件包

<img src="https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20240309111650481.png?imageMogr2/format/webp" alt="image-20240309111650481" style="zoom:60%;" />

![image-20240309111746758](https://pic-bed-1302552283.cos.ap-guangzhou.myqcloud.com/image-20240309111746758.png?imageMogr2/format/webp)

点击 `Continue` => `Preserve settings` => `Install （FAT32 + exFAT）`=> `Continue`

等待进度条完成后，点击 `Reboot` 重启机器，即可完成升级。

开机后再次查看系统版本，就可以看到已经升级到最新版本了。
