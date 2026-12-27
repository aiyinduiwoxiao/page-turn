# Page Turn（网页分段滚轮）

Copyright (C) 2026 刘俊彦（字镇朴）  
许可：GNU Affero General Public License v3.0 或更高版本（AGPL-3.0-or-later），完整条款见 [LICENSE](LICENSE)。

仓库：<https://gitee.com/ljyzp/page-turn> · <https://github.com/aiyinduiwoxiao/page-turn>

一个通用的浏览器用户脚本：按住鼠标右键再推滚轮，在页面的几个“段”之间上下跳转。
默认从上到下依次识别：**页面顶部 → 视频 → 评论区 → 页底**；页面上没有视频或评论区时会自动跳过。

## 相关项目

- [DSH Turn](https://gitee.com/ljyzp/dsh-turn)（[GitHub](https://github.com/aiyinduiwoxiao/dsh-turn)）：给 DeepSeek Harness Web 用的客户端插件，用同样的“按住右键 + 滚轮”手势按对话轮前进 / 后退，并提供半步停靠、正文逐页速览、轮次目录和目标电梯。只作用于 DSH 对话，本脚本则面向任意网页。
- 两者不会同时响应手势：检测到 DSH Turn（`window.__DSH_TURN__`）时，本脚本会自动停用；在 DSH 页面里请使用 DSH Turn。

## 安装

需要先安装用户脚本管理器（Tampermonkey、Violentmonkey、ScriptCat 等），然后任选一种方式：

1. 在管理器里新建脚本，把 `page-turn.user.js` 的全部内容粘贴进去并保存；
2. 或把 `page-turn.user.js` 拖进浏览器窗口，按提示安装；
3. 或让浏览器允许访问本地文件后直接打开 `page-turn.user.js`。

安装后访问任意网页即可生效；浏览器需要刷新已打开的页面。

## 操作

| 操作 | 行为 |
| --- | --- |
| 按住右键 + 滚轮向下 | 跳到下一段 |
| 按住右键 + 滚轮向上 | 跳到上一段 |
| 普通滚轮 | 保持原生滚动，不受影响 |
| 左键/中键 + 滚轮 | 保持原生滚动，不切换分段 |
| 输入框、文本域、可编辑区域内右键 | 交给网页原生右键菜单，不启动手势 |
| 会话区外或页面无法滚动时右键 | 不拦截右键菜单 |
| 右键手势期间 | 不弹出浏览器的右键菜单和网页自己的右键菜单；需要用右键菜单时按住 `Ctrl` 再右键（或使用键盘菜单键） |

跳跃是立即定位，不做平滑滚动。会话区右上角会短暂显示当前段名和序号，例如 `视频 · 2/4`。

## 分段规则

- **页面顶部**：滚动到 0。
- **视频**：优先使用站点适配器（B 站 `#bilibili-player`、YouTube `#movie_player` 等），其他站点查找面积最大的可见 `<video>` 或视频 `<iframe>`，并把播放器外层容器一起算进去。若播放器高度不超过可视区域，会上下居中，使播放器的上界和下界都在视口内；若播放器比视口还高，只靠滚动无法同时显示上下界，此时对齐顶部。
- **评论区**：B 站使用 `#commentapp` / `bili-comments`；YouTube 使用 `#comments` / `ytd-comments`；其他站点按 `comment`、`comments`、`reply`、`disqus`、`giscus` 等 id、class、aria 属性以及“评论 / Comments”标题启发式识别。评论区只跳到开头，不会尝试塞进整个评论区。
- **页底**：滚动到最大位置。
- 固定顶栏（例如 B 站的导航栏）会被识别为顶部安全距离，评论区不会停在导航栏后面。
- 页面使用独立滚动容器而不是窗口滚动时，会按鼠标位置找到那个容器。

## B 站评论排序（附加功能）

在 B 站页面，用户脚本管理器菜单里会出现：

- `B站评论排序：跟随网站`（默认，不干预）
- `B站评论排序：最热`
- `B站评论排序：按时间`

选择后偏好会保存在用户脚本存储里；进入新的 B 站视频/动态页时，脚本会等待新版 Shadow DOM 评论区出现并点击对应的“最热 / 最新”按钮。需要登录才能看到完整评论或排序按钮时，脚本不会绕过登录限制。

脚本也兼容旧版 `.comment-container .reply-header .nav-sort` 排序条。如果只想临时切换，也可以在控制台调用：

```js
window.__PAGE_TURN__.setCommentSort("hot");   // 最热
window.__PAGE_TURN__.setCommentSort("time");  // 按时间
window.__PAGE_TURN__.setCommentSort("site");  // 跟随网站
```

## 调试接口

为排查问题或做二次开发，页面里暴露了：

```js
window.__PAGE_TURN__.version
window.__PAGE_TURN__.segments()        // [{ kind, label, target, index }, ...]
window.__PAGE_TURN__.current()         // 当前所在分段
window.__PAGE_TURN__.goto("video")     // "top" | "video" | "comments" | "bottom"
window.__PAGE_TURN__.next()
window.__PAGE_TURN__.previous()
window.__PAGE_TURN__.getCommentSort()
```

## 站点适配

内置适配器在 `page-turn.user.js` 顶部的 `SITE_ADAPTERS` 数组中，每一项可以提供 `match(host)`、`video()`、`comments()` 和可选的排序动作。遇到识别不对的站点时，可以在里面加一项站点专属选择器；读取 Shadow DOM 时需要页面提供开放影子根（B 站评论区就是）。

## 已知边界

- 评论区和视频都是启发式识别：评论在封闭 Shadow DOM、Canvas 或跨域 iframe 中时可能找不到；页面有多个视频时默认选面积最大的一个。
- 视频比视口高时只能对齐顶部，无法同时显示上下界（除非网站自己支持缩放或网页全屏）。
- 部分站点（例如 B 站滚动后的悬浮小窗播放器）会把播放器移出文档流；B 站适配器使用布局占位元素 `#bilibili-player`，通用站点遇到固定/悬浮视频时会跳过视频段。
- 会话区里的右键菜单会被手势占用：在按下右键就触发菜单的平台（如 Chromium/Linux、macOS）上，普通右键菜单也需要用 `Ctrl+右键` 才能打开。
- 检测到 DSH Turn（`window.__DSH_TURN__`）时会自动停用，避免和 DSH Turn 的右键滚轮手势重复触发。

## 许可证

Copyright (C) 2026 刘俊彦（字镇朴）

本项目以 GNU Affero General Public License v3.0 或更高版本（`AGPL-3.0-or-later`）发布，完整条款见 [LICENSE](LICENSE)。

本项目是独立的通用浏览器用户脚本，与 DeepSeek Harness（DSH）官方无关。

<a href="https://github.com/deepseek-ai/deepseek-harness"><img src="assets/dsh-badge.png" alt="powered by dsh" width="121" height="20"></a>
