# Spell Parser

## TODO

  - [ ] LoRA模型列表
  - [ ] firefox不支持网页图片拖拽
  - [ ] ~~chromr 不支持部分目录的本地图片拖拽 ~~flatpak限制
  - [ ] parse data from workflow
  - [x] 没有model的图片不应该出现

## 开发与测试

```bash
npm install
npm run dev
npm test
npm run build
```

测试覆盖元数据解析、标签匹配和安全渲染。

## 贡献指南

高亮基于字典，有缺少的character和artist可以发个PR。

## 致谢

本项目使用了以下优秀的开源库和组件：

- [exifreader](https://github.com/mattiasw/exifreader) - 用于读取图片元数据
- [Vite](https://github.com/vitejs/vite) - 前端构建工具
- [gh-pages](https://github.com/tschaub/gh-pages) - GitHub Pages部署
- [RemixIcon](https://github.com/Remix-Design/remixicon) - 图标库
- [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) - CSS框架
- [tailwind-scrollbar](https://github.com/adoxography/tailwind-scrollbar) - 滚动条样式
- [Google Analytics](https://analytics.google.com) - 网站访问统计

## 许可证

MIT License