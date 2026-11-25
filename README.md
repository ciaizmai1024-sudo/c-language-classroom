# C 语言学习室

课堂 C 语言练习与作业管理。需要 Node.js 26、npm 和可通过 `cc` 调用的 C 编译器（如 Clang 或 GCC）。

```sh
npm ci
npm run build
cp .env.example .env
# 用编辑器将 .env 中的 HOST 改为 127.0.0.1，再继续
chmod 600 .env
npm run init
npm start
```

打开 http://127.0.0.1:3000。首次登录信息保存在 `data/首次登录.txt`；修改初始密码后删除该文件。用 `npm run account --` 查看本地账号管理命令。不要提交凭据、数据库、学号表或作业。在线编译运行应在隔离的环境中使用，不要把本地试用实例直接暴露到公网。

推送形如 `vX.Y.Z` 的标签可触发 GitHub Release。Actions 会检查、构建和测试，标签通过后发布前端构建归档和校验和；不会部署生产。现有 Mac 部署参见 [部署说明](deploy/sg-static.md)。
