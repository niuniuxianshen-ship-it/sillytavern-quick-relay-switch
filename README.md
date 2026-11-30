# 快速切换中转模型

在 SillyTavern 的聊天输入区，一键切换已保存的中转站和模型。API 连接页也保留同一个入口。

## 安装

1. 在 SillyTavern 1.19.1 或更高版本中，确认内置 Connection Manager 已启用。
2. 打开「扩展」→「安装扩展」，粘贴仓库地址。

   ```text
   https://github.com/niuniuxianshen-ship-it/sillytavern-quick-relay-switch
   ```

## 使用

1. 在 API 连接页连接一个中转站并选好模型。
2. 点击「快速切换模型」→「保存当前连接」，给这组配置命名。
3. 保存其他中转站或模型后，点聊天输入区当前模型的名称，选择要用的配置。

切换由酒馆内置 Connection Manager 执行。扩展使用现有的连接配置，遵循每条配置的排除项。如果需要跨中转站沿用当前提示词预设，在内置的连接配置编辑器中排除「预设」。

## 许可证

MIT。实现参照 [SillyTavern 扩展开发文档](https://docs.sillytavern.app/for-contributors/writing-extensions/)。
