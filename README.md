# tvs-drpy

把 tvs 服务导出的标准 TVBox JSON 配置（family.json，CMS type 1 采集站）
转换成 PandaTv 可导入的 DRPY 格式，部署在 Cloudflare Pages。

## 端点

- `/drpy.json?key=<ACCESS_KEY>` — 合并配置（全部站点，一份配置导入 Panda）
  Panda 移动端：设置 → 线路 → 管理 → 添加 → DRPY 线路 → 填远程地址
- `/sites/<key>.js?key=<ACCESS_KEY>` — 单站 DRPY JS 脚本
- 任意端点加 `&src=<URL编码后的 TVBox JSON 地址>` 可动态转换其他源，不填则用 `TVS_FAMILY_URL`
- `/` — 说明页
- `/health` — 健康检查

## 环境变量（Pages Secret）

- `TVS_FAMILY_URL` — tvs 订阅的 family.json 完整地址（含 token，勿入库）
- `ACCESS_KEY` — 访问密钥，请求须带 `?key=`

上游配置与各站分类在边缘缓存 1 小时，源更新自动跟随。

## 部署

```bash
python3 deploy.py pages deploy public --project-name tvs-drpy --branch main --commit-dirty=true
```

实际部署走 custom.cloudflare 连接器的 cf.py（pages-set-secret / pages-deploy），
wrangler 启动器只认 gmail-otp 项目。注意：secret 必须一次 PATCH 全部设置，
逐个设置会把其他 secret 冲掉（读回值为空）。
