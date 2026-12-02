# 快速切换中转模型

点击聊天输入栏里显示当前模型的快切按钮，在弹出的菜单中先选 API 来源，再选模型。菜单顶部可以配置来源。适用于 SillyTavern 社区原版的手机和电脑版，也适配 Claude Web 手机布局。

## 安装与使用

1. 在 SillyTavern 1.19.1 或更高版本启用内置 Connection Manager。
2. 在「扩展 → 安装扩展」输入本仓库地址。
3. 「快切」会列出现有连接配置。用「配置 API 来源」添加 OpenAI 兼容中转站、OpenAI、Anthropic Claude、Google Gemini、DeepSeek 等。每个来源都可以自定义名称。
4. 选择供应商后，可以搜索模型。接口没有返回列表时，可输入模型 ID。

## 对比来源和重试

- 打开「对比来源」，核对模型 ID。可以测试一个来源，也可以依次测试全部可用来源。
- 测速发送固定短句，可能消耗少量额度。流式结果显示首段正文耗时，非流式结果显示完整回复耗时。五分钟内再次打开对比页会显示上次结果。
- 找到可用的来源后点「使用」。单人聊最后一条是用户消息时，其他来源还可点「换源重试」，让酒馆接着生成回复。

供应商密钥写入酒馆原有密钥库。扩展保存名称、地址、密钥引用和手动使用过的模型。现有连接配置可以继续在酒馆的 API 连接页管理。

## 设计来源

参考 Open Claude UI 的暖色、表面层次和选择器交互。使用原生 HTML 和 CSS，无 React 运行时依赖。

[Open Claude UI](https://github.com/Caho1/open-claude-ui) ｜ [SillyTavern 扩展开发文档](https://docs.sillytavern.app/for-contributors/writing-extensions/)
