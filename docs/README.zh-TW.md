# Yori AI

[English](https://github.com/waifu-lab/Yori-AI/blob/main/README.md) | [Chinese](https://github.com/waifu-lab/Yori-AI/blob/main/docs/README_zh.md)

Yori AI 是一個個人 AI 桌寵啟動器，無法獨立運作，需運行[waifu](https://github.com/waifu-lab/waifu)後端。



## 快速開始

安裝 Yori AI 後，在「設定 → Waifu」就能安裝、啟動與更新 waifu 後端。如果已經用 `uv tool install waifucore` 安裝過，Yori 會直接管理同一份。

## 開發


安裝相依套件：

```sh
pnpm install
```

開發時執行網頁應用：

```sh
pnpm dev
```

開發時執行桌面應用：

```sh
pnpm tauri:dev
```



建置網頁與桌面目標：

```sh
pnpm build
pnpm tauri:build
```
