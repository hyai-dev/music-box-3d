# 八音盒 · 欢乐颂

在浏览器里实时转着看的 3D 八音盒。

在线查看：https://hyai-dev.github.io/music-box-3d/

- 左键拖动旋转，滚轮缩放，右键平移；手机单指旋转、双指缩放
- 拖动右侧摇柄摇响它，拖动盒盖开合；可以开声音、自动演奏、散开零件、调转速

模型用 Python 代码在 Blender 里建成，导出后由 Three.js 实时显示。

## 第三方库

`vendor/` 里是 [Three.js](https://github.com/mrdoob/three.js) r128（含 OrbitControls、GLTFLoader），MIT 许可，Copyright © 2010-2021 three.js authors。
