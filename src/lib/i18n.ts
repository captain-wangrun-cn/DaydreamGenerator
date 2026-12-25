import type { UiLanguage } from "@/lib/llm/types";

export type LanguageOption = {
  value: UiLanguage;
  label: string;
  locale: string;
};

export type AppStrings = {
  steps: Array<{ title: string; caption: string }>;
  ready: string;
  masthead: string;
  hero: string;
  language: string;
  languageHint: string;
  themeLabel: string;
  tavilyLabel: string;
  tavilyPlaceholder: string;
  providerWarningDefault: string;
  directInfoTitle: string;
  directInfoBody: string;
  searchInfoTitle: string;
  searchInfoBody: string;
  saveConfig: string;
  clearConfig: string;
  directPreferred: string;
  useTools: string;
  promptLabel: string;
  promptPlaceholder: string;
  referenceLabel: string;
  referenceLabelNoVideo: string;
  referenceHint: string;
  referenceHintNoVideo: string;
  editReferenceLabel: string;
  editReferenceHint: string;
  editReferenceLabelGemini: string;
  editReferenceHintGemini: string;
  geminiBaseUrlHint: string;
  videoGeminiOnlyError: string;
  videoFrameHint: string;
  captureFrame: string;
  remove: string;
  avatarLabel: string;
  avatarHint: string;
  cropToggle: string;
  cropTitle: string;
  cropZoom: string;
  cropX: string;
  cropY: string;
  applyCrop: string;
  useOriginal: string;
  cancelCrop: string;
  jsonPreview: string;
  llmConfirm: string;
  multiSelect: string;
  noOptions: string;
  customAnswer: string;
  customPlaceholder: string;
  useCustom: string;
  currentAnswer: string;
  prevQuestion: string;
  nextQuestion: string;
  finishQuestions: string;
  skipQuestion: string;
  startGenerate: string;
  regenerate: string;
  generating: string;
  errorDetails: string;
  copyErrorDetails: string;
  copiedErrorDetails: string;
  localDraft: string;
  thinkingSummary: string;
  searchLog: string;
  downloadJson: string;
  downloadPng: string;
  expiresLabel: string;
  createShare: string;
  saveHistory: string;
  copyShare: string;
  historyTitle: string;
  historyEmpty: string;
  restore: string;
  delete: string;
  clearHistory: string;
  noAvatar: string;
  noDescription: string;
  cardWithAvatar: string;
  cardWithoutAvatar: string;
  oneHour: string;
  oneDay: string;
  sevenDays: string;
  prevStep: string;
  nextStep: string;
  footer: string;
  saveCard: string;
  streamPreview: string;
  retryFromCheckpoint: string;
  fetchModels: string;
  fetchingModels: string;
  selectModel: string;
  modeNormal: string;
  modeNormalHint: string;
  modeStory: string;
  modeStoryHint: string;
  modeLabel: string;
  editWithAi: string;
  editModalTitle: string;
  editInstructionLabel: string;
  editInstructionPlaceholder: string;
  startEdit: string;
  editing: string;
  acceptEdit: string;
  discardEdit: string;
  editAccepted: string;
  editDiscarded: string;
  wrisChecking: string;
  wrisSignedIn: string;
  wrisLoginRequired: string;
  wrisLoginAction: string;
  wrisQuota: string;
  wrisExhausted: string;
  wrisUnavailable: string;
  wrisHint: string;
  tierHigh: string;
  tierMedium: string;
  tierLow: string;
};

export const languageOptions: LanguageOption[] = [
  { value: "zh-CN", label: "简体中文", locale: "zh-CN" },
  { value: "en-US", label: "English", locale: "en-US" },
  { value: "ja-JP", label: "日本語", locale: "ja-JP" }
];

export const copy: Record<UiLanguage, AppStrings> = {
  "zh-CN": {
    steps: [
      { title: "连接", caption: "选择模型并填写 API key" },
      { title: "灵感", caption: "写下描述、上传参考素材" },
      { title: "生成", caption: "让 LLM 采访并产出卡片" },
      { title: "微调", caption: "设置头像、校对 JSON" },
      { title: "导出", caption: "下载、生成直链、存历史" }
    ],
    ready: "准备好了。先写一句灵感，我们把它搓成可导入的角色卡。",
    masthead: "把白日梦，装进角色卡。",
    hero: "一句话灵感 · 一键生成角色卡 · JSON / PNG 多格式导出",
    language: "语言",
    languageHint: "影响网页界面，以及生成角色卡 first_mes 的语言。",
    themeLabel: "切换主题：自动 / 浅色 / 深色",
    tavilyLabel: "Tavily API Key（可选，启用搜索）",
    tavilyPlaceholder: "tvly-... · 服务端已配置则无需填写",
    providerWarningDefault: "参考图片会作为多模态输入发送；参考视频仅 Gemini / Gemini-Compatible 模式发送。头像不会发送给 LLM。",
    directInfoTitle: "直连优先，代理兜底。",
    directInfoBody: "API key 只有点击保存连接时才进入浏览器缓存；CORS 或上传限制导致直连失败时，才会把本次 key 临时发给后端转发。",
    searchInfoTitle: "网络搜索。",
    searchInfoBody: "填写 Tavily API Key 后，LLM 可在生成过程中搜索互联网补充角色背景。服务端若已配置 TAVILY_API_KEY 则无需客户端填写。",
    saveConfig: "保存连接配置",
    clearConfig: "清除缓存配置",
    directPreferred: "浏览器直连优先",
    useTools: "使用 tool call",
    promptLabel: "自由描述",
    promptPlaceholder: "例如：参考截图里是一个 X 帖子的暧昧吵架场景，我想让 AI 扮演发帖人，继续和我对话。",
    referenceLabel: "参考素材：截图 / 图片 / 视频 / 文本文件",
    referenceLabelNoVideo: "参考素材：截图 / 图片 / 文本文件",
    referenceHint: "参考素材用于让 LLM 理解场景和人物关系。图片 8MB，视频 24MB（Gemini / Gemini-Compatible 支持，建议直连且小于 15MB），文本 512KB；文本文件会直接嵌入提示词。",
    referenceHintNoVideo: "参考素材用于让 LLM 理解场景和人物关系。图片 8MB，文本 512KB（切换到 Gemini / Gemini-Compatible 模式可上传视频）；文本文件会直接嵌入提示词。",
    editReferenceLabel: "参考文本文件：可选",
    editReferenceHint: "上传设定文档、角色资料或聊天记录等文本文件，编辑时一并交给 LLM 参考。",
    editReferenceLabelGemini: "参考素材（图片 / 视频 / 文本）：可选",
    editReferenceHintGemini: "Gemini / Gemini-Compatible 编辑模式下可同时附带参考图片、视频和文本文件。",
    geminiBaseUrlHint: "填写兼容 Gemini REST 的根地址（如 https://your-proxy.example.com/v1beta），请求会自动拼接 /models/{model}:generateContent。",
    videoGeminiOnlyError: "视频上传仅在 Gemini / Gemini-Compatible 模式下支持。",
    videoFrameHint: "如果参考视频里有适合的画面，也可以播放到某一帧并截为卡片头像。",
    captureFrame: "截取当前帧为头像",
    remove: "移除",
    avatarLabel: "卡片头像：仅图片",
    avatarHint: "头像只用于 PNG 卡片和 PNG 直链，不会作为参考素材发送给 LLM。没有头像时会导出 JSON。",
    cropToggle: "上传后裁剪为 1:1",
    cropTitle: "裁剪头像",
    cropZoom: "缩放",
    cropX: "水平位置",
    cropY: "垂直位置",
    applyCrop: "应用 1:1 裁剪",
    useOriginal: "使用原图",
    cancelCrop: "取消",
    jsonPreview: "结构化卡片 JSON 预览 / 手动编辑",
    llmConfirm: "LLM 想确认",
    multiSelect: "可多选",
    noOptions: "这个模型没有提供候选项，可以直接写自定义回答。",
    customAnswer: "自定义回答",
    customPlaceholder: "写一个更准确的答案，然后点使用自定义",
    useCustom: "使用自定义",
    currentAnswer: "当前答案：",
    prevQuestion: "上一题",
    nextQuestion: "下一题",
    finishQuestions: "完成问答",
    skipQuestion: "跳过本题",
    startGenerate: "连接 LLM 并开始生成",
    regenerate: "重新生成角色卡",
    generating: "正在连接并生成...",
    errorDetails: "完整错误信息",
    copyErrorDetails: "复制错误",
    copiedErrorDetails: "错误信息已复制。",
    localDraft: "本地草稿",
    thinkingSummary: "查看模型思考摘要",
    searchLog: "网络搜索记录",
    downloadJson: "下载 JSON",
    downloadPng: "下载 PNG",
    expiresLabel: "直链有效期",
    createShare: "生成有效期直链",
    saveHistory: "保存到本地历史",
    copyShare: "复制直链",
    historyTitle: "本地历史",
    historyEmpty: "生成成功后会自动保存到这里，也可以手动保存当前卡片。",
    restore: "恢复",
    delete: "删除",
    clearHistory: "清空历史",
    noAvatar: "无头像",
    noDescription: "无描述",
    cardWithAvatar: "检测到卡片头像：可导出 PNG 角色卡，也可生成 PNG 直链。",
    cardWithoutAvatar: "未设置卡片头像：默认导出 JSON 和 JSON 直链。",
    oneHour: "1 小时",
    oneDay: "24 小时",
    sevenDays: "7 天",
    prevStep: "上一步",
    nextStep: "下一步",
    footer: "提醒：参考素材用于生成语义，头像用于导出文件。浏览器缓存 key 适合个人工具；如果公开部署给别人使用，请让每个用户填写自己的 key。",
    saveCard: "保存",
    streamPreview: "AI 实时输出",
    retryFromCheckpoint: "从搜索进度重试",
    fetchModels: "获取模型列表",
    fetchingModels: "正在获取模型...",
    selectModel: "选择模型",
    modeNormal: "普通角色卡片",
    modeNormalHint: "生成一个对话角色卡，适合日常聊天、角色扮演。",
    modeStory: "剧情角色卡片",
    modeStoryHint: "生成带完整剧情结构的角色卡，含多幕章节、分支走向和剧情推进指令。",
    modeLabel: "卡片类型",
    editWithAi: "AI 编辑",
    editModalTitle: "AI 辅助编辑",
    editInstructionLabel: "描述你想做的修改",
    editInstructionPlaceholder: "例如：让性格更冷淡一些，把名字改成 Alice，添加一段神秘的背景故事……",
    startEdit: "开始编辑",
    editing: "正在编辑…",
    acceptEdit: "接受修改",
    discardEdit: "放弃修改",
    editAccepted: "已应用 AI 编辑。",
    editDiscarded: "已放弃本次编辑。",
    wrisChecking: "正在检查登录状态…",
    wrisSignedIn: "已登录 {name}，可免费使用 wris 账户通道。",
    wrisLoginRequired: "wris 账户通道需要先登录 wris.me 账号。",
    wrisLoginAction: "登录 wris 账号",
    wrisQuota: "今日已用 {used}/{limit} 次，还剩 {remaining} 次；每分钟最多 {rpm} 次。",
    wrisExhausted: "今日免费额度已用完（每天 {limit} 次），明天再来。",
    wrisUnavailable: "免费通道尚未开放，敬请期待。",
    wrisHint: "上游 Key 由 wris.me 服务端托管，登录即可免费使用，无需配置；模型按 高 / 中 / 低 三档选择，用量与配额见 auth.wris.me 账号页。",
    tierHigh: "高（效果最好）",
    tierMedium: "中（均衡）",
    tierLow: "低（最快）"
  },
  "en-US": {
    steps: [
      { title: "Connect", caption: "Choose a model and API key" },
      { title: "Idea", caption: "Describe the card and add references" },
      { title: "Generate", caption: "Let the LLM ask and draft" },
      { title: "Refine", caption: "Set avatar and review JSON" },
      { title: "Export", caption: "Download, share, and save" }
    ],
    ready: "Ready. Write one idea and we will turn it into an importable character card.",
    masthead: "Turn daydreams into character cards.",
    hero: "One-line ideas · Guided generation · JSON / PNG export",
    language: "Language",
    languageHint: "Changes the page UI and the generated card's first_mes language.",
    themeLabel: "Switch theme: auto / light / dark",
    tavilyLabel: "Tavily API Key (optional, enables search)",
    tavilyPlaceholder: "tvly-... · leave blank if configured on the server",
    providerWarningDefault: "Reference images are sent as multimodal input. Reference videos are sent only with Gemini / Gemini-Compatible. Avatars are never sent to the LLM.",
    directInfoTitle: "Direct first, proxy fallback.",
    directInfoBody: "The API key is cached in the browser only when you save connection settings. If CORS or upload limits block direct calls, this key is sent temporarily through the backend proxy for that request.",
    searchInfoTitle: "Web search.",
    searchInfoBody: "After you add a Tavily API key, the LLM can search the web during generation. If TAVILY_API_KEY is configured on the server, the client key is optional.",
    saveConfig: "Save connection",
    clearConfig: "Clear saved key",
    directPreferred: "Prefer browser direct",
    useTools: "Use tool calls",
    promptLabel: "Freeform description",
    promptPlaceholder: "Example: the screenshot is a tense flirtatious argument. I want the AI to roleplay as the poster and continue with me.",
    referenceLabel: "References: screenshots / images / videos / text files",
    referenceLabelNoVideo: "References: screenshots / images / text files",
    referenceHint: "References help the LLM understand scene and relationships. Images 8MB, videos 24MB (Gemini / Gemini-Compatible only; direct mode and under 15MB recommended), text files 512KB; text files are embedded in the prompt.",
    referenceHintNoVideo: "References help the LLM understand scene and relationships. Images 8MB, text files 512KB (switch to Gemini / Gemini-Compatible to upload videos); text files are embedded in the prompt.",
    editReferenceLabel: "Reference text files: optional",
    editReferenceHint: "Upload setting docs, character notes, or chat logs to give the LLM context while editing.",
    editReferenceLabelGemini: "References (images / videos / text): optional",
    editReferenceHintGemini: "In Gemini / Gemini-Compatible edit mode, you can attach reference images, videos, and text files.",
    geminiBaseUrlHint: "Enter a Gemini REST-compatible base URL (e.g. https://your-proxy.example.com/v1beta). /models/{model}:generateContent is appended automatically.",
    videoGeminiOnlyError: "Video upload is only supported in Gemini / Gemini-Compatible mode.",
    videoFrameHint: "If a video has a good frame, play to that moment and capture it as the card avatar.",
    captureFrame: "Capture current frame",
    remove: "Remove",
    avatarLabel: "Card avatar: image only",
    avatarHint: "Avatar is only used for PNG cards and share links. It is not sent to the LLM as reference material.",
    cropToggle: "Crop upload to 1:1",
    cropTitle: "Crop avatar",
    cropZoom: "Zoom",
    cropX: "Horizontal",
    cropY: "Vertical",
    applyCrop: "Apply 1:1 crop",
    useOriginal: "Use original",
    cancelCrop: "Cancel",
    jsonPreview: "Structured card JSON preview / manual edit",
    llmConfirm: "LLM wants to confirm",
    multiSelect: "Multi-select",
    noOptions: "This model did not provide options. You can write a custom answer.",
    customAnswer: "Custom answer",
    customPlaceholder: "Write a more accurate answer, then use it",
    useCustom: "Use custom",
    currentAnswer: "Current answer: ",
    prevQuestion: "Previous",
    nextQuestion: "Next",
    finishQuestions: "Finish",
    skipQuestion: "Skip",
    startGenerate: "Connect LLM and generate",
    regenerate: "Regenerate card",
    generating: "Connecting and generating...",
    errorDetails: "Full error details",
    copyErrorDetails: "Copy error",
    copiedErrorDetails: "Error details copied.",
    localDraft: "Local draft",
    thinkingSummary: "View model summary",
    searchLog: "Search log",
    downloadJson: "Download JSON",
    downloadPng: "Download PNG",
    expiresLabel: "Share link expiry",
    createShare: "Create expiring share link",
    saveHistory: "Save to local history",
    copyShare: "Copy share link",
    historyTitle: "Local history",
    historyEmpty: "Successful generations are saved here. You can also save the current card manually.",
    restore: "Restore",
    delete: "Delete",
    clearHistory: "Clear history",
    noAvatar: "No avatar",
    noDescription: "No description",
    cardWithAvatar: "Avatar detected: you can export a PNG card or create a PNG share link.",
    cardWithoutAvatar: "No avatar set: JSON download and JSON share links are used by default.",
    oneHour: "1 hour",
    oneDay: "24 hours",
    sevenDays: "7 days",
    prevStep: "Previous",
    nextStep: "Next",
    footer: "Note: references are used for generation context; avatar is used for exported files. Browser-cached keys are best for personal tools.",
    saveCard: "Save",
    streamPreview: "AI live output",
    retryFromCheckpoint: "Retry from checkpoint",
    fetchModels: "Fetch models",
    fetchingModels: "Fetching models...",
    selectModel: "Select model",
    modeNormal: "Standard Card",
    modeNormalHint: "Generate a conversational character card for everyday chat and roleplay.",
    modeStory: "Story Card",
    modeStoryHint: "Generate a character card with full plot structure, multi-act chapters, branching points, and story progression instructions.",
    modeLabel: "Card Type",
    editWithAi: "AI Edit",
    editModalTitle: "AI-Assisted Editing",
    editInstructionLabel: "Describe the changes you want",
    editInstructionPlaceholder: "e.g. make the personality colder, change name to Alice, add a mysterious backstory…",
    startEdit: "Start editing",
    editing: "Editing…",
    acceptEdit: "Accept changes",
    discardEdit: "Discard changes",
    editAccepted: "AI edits applied.",
    editDiscarded: "Edit discarded.",
    wrisChecking: "Checking sign-in status…",
    wrisSignedIn: "Signed in as {name}. The wris account channel is free to use.",
    wrisLoginRequired: "The wris account channel requires signing in to wris.me.",
    wrisLoginAction: "Sign in with wris",
    wrisQuota: "Used {used}/{limit} today, {remaining} left; max {rpm} requests per minute.",
    wrisExhausted: "Daily free quota used up ({limit}/day). Come back tomorrow.",
    wrisUnavailable: "The free channel is not available yet.",
    wrisHint: "The upstream key is hosted server-side by wris.me — sign in and use it for free, no setup needed. Pick a quality tier (High / Medium / Low); quota details are on your account page at auth.wris.me.",
    tierHigh: "High (best quality)",
    tierMedium: "Medium (balanced)",
    tierLow: "Low (fastest)"
  },
  "ja-JP": {
    steps: [
      { title: "接続", caption: "モデルと API key を設定" },
      { title: "アイデア", caption: "説明を書き、参考素材を追加" },
      { title: "生成", caption: "LLM が質問してカードを作成" },
      { title: "調整", caption: "头像と JSON を確認" },
      { title: "出力", caption: "下载、共有、履歴保存" }
    ],
    ready: "準備完了です。ひとことのアイデアから、インポート可能なキャラクターカードにします。",
    masthead: "白昼夢を、キャラクターカードへ。",
    hero: "ひとことアイデア · ガイド付き生成 · JSON / PNG 出力",
    language: "言語",
    languageHint: "ページ表示と、生成カードの first_mes の言語に反映されます。",
    themeLabel: "テーマ切替：自動 / ライト / ダーク",
    tavilyLabel: "Tavily API Key（任意、検索を有効化）",
    tavilyPlaceholder: "tvly-... · サーバー設定済みなら空欄で可",
    providerWarningDefault: "参考画像はマルチモーダル入力として送信されます。参考動画は Gemini / Gemini-Compatible のみ送信します。头像は LLM に送信しません。",
    directInfoTitle: "直結優先、プロキシで補助。",
    directInfoBody: "API key は接続設定を保存した時だけブラウザに保存されます。CORS やアップロード制限で直結できない場合のみ、そのリクエストで一時的にバックエンドへ送ります。",
    searchInfoTitle: "Web 検索。",
    searchInfoBody: "Tavily API Key を入力すると、生成中に LLM が Web 検索で背景情報を補えます。サーバーに TAVILY_API_KEY がある場合、クライアント側入力は不要です。",
    saveConfig: "接続設定を保存",
    clearConfig: "保存キーを削除",
    directPreferred: "ブラウザ直結を優先",
    useTools: "tool call を使用",
    promptLabel: "自由記述",
    promptPlaceholder: "例：スクショは少し甘く緊張感のある口論です。AI には投稿者として続きを演じてほしい。",
    referenceLabel: "参考素材：スクショ / 画像 / 動画 / テキストファイル",
    referenceLabelNoVideo: "参考素材：スクショ / 画像 / テキストファイル",
    referenceHint: "参考素材は場面や関係性の理解に使います。画像 8MB、動画 24MB（Gemini / Gemini-Compatible のみ、直結・15MB 未満推奨）、テキスト 512KB。テキストファイルはプロンプトに埋め込みます。",
    referenceHintNoVideo: "参考素材は場面や関係性の理解に使います。画像 8MB、テキスト 512KB（Gemini / Gemini-Compatible に切り替えると動画をアップロード可能）。テキストファイルはプロンプトに埋め込みます。",
    editReferenceLabel: "参考テキストファイル：任意",
    editReferenceHint: "設定資料やキャラクター情報、チャットログなどのテキストファイルをアップロードすると、編集時に LLM へ渡します。",
    editReferenceLabelGemini: "参考素材（画像 / 動画 / テキスト）：任意",
    editReferenceHintGemini: "Gemini / Gemini-Compatible 編集モードでは画像・動画・テキストファイルを添付できます。",
    geminiBaseUrlHint: "Gemini REST 互換のベース URL（例：https://your-proxy.example.com/v1beta）を入力してください。/models/{model}:generateContent が自動で付与されます。",
    videoGeminiOnlyError: "動画のアップロードは Gemini / Gemini-Compatible モードでのみサポートされています。",
    videoFrameHint: "参考動画に良い場面があれば、そのフレームをカード头像として切り出せます。",
    captureFrame: "現在フレームを头像にする",
    remove: "削除",
    avatarLabel: "カード头像：画像のみ",
    avatarHint: "头像は PNG カードと共有リンクだけに使います。参考素材として LLM には送りません。",
    cropToggle: "アップロード後 1:1 に裁剪",
    cropTitle: "头像を裁剪",
    cropZoom: "拡大",
    cropX: "水平位置",
    cropY: "垂直位置",
    applyCrop: "1:1 裁剪を適用",
    useOriginal: "原图を使う",
    cancelCrop: "取消",
    jsonPreview: "構造化カード JSON プレビュー / 手動編集",
    llmConfirm: "LLM の確認",
    multiSelect: "複数選択",
    noOptions: "このモデルは候補を出しませんでした。自由回答を書けます。",
    customAnswer: "自由回答",
    customPlaceholder: "より正確な回答を書いてから使用",
    useCustom: "自由回答を使う",
    currentAnswer: "現在の回答：",
    prevQuestion: "前へ",
    nextQuestion: "次へ",
    finishQuestions: "問答を完了",
    skipQuestion: "この質問を飛ばす",
    startGenerate: "LLM に接続して生成",
    regenerate: "カードを再生成",
    generating: "接続して生成中...",
    errorDetails: "完全なエラー情報",
    copyErrorDetails: "エラーをコピー",
    copiedErrorDetails: "エラー情報をコピーしました。",
    localDraft: "ローカル下書き",
    thinkingSummary: "モデル要約を見る",
    searchLog: "検索履歴",
    downloadJson: "JSON 下载",
    downloadPng: "PNG 下载",
    expiresLabel: "共有リンク期限",
    createShare: "期限付き共有リンクを生成",
    saveHistory: "履歴に保存",
    copyShare: "共有リンクをコピー",
    historyTitle: "ローカル履歴",
    historyEmpty: "生成成功後ここに保存されます。現在のカードも手動保存できます。",
    restore: "復元",
    delete: "削除",
    clearHistory: "履歴を空にする",
    noAvatar: "头像なし",
    noDescription: "説明なし",
    cardWithAvatar: "カード头像があります：PNG カード出力と PNG 共有リンクを使えます。",
    cardWithoutAvatar: "カード头像がありません：既定では JSON 出力と JSON 共有リンクを使います。",
    oneHour: "1 時間",
    oneDay: "24 時間",
    sevenDays: "7 日",
    prevStep: "前へ",
    nextStep: "次へ",
    footer: "注意：参考素材は生成文脈に、头像は出力ファイルに使います。ブラウザ保存 key は個人利用向きです。",
    saveCard: "保存",
    streamPreview: "AI リアルタイム出力",
    retryFromCheckpoint: "チェックポイントから再試行",
    fetchModels: "モデル一覧を取得",
    fetchingModels: "モデル取得中...",
    selectModel: "モデルを選択",
    modeNormal: "通常キャラクターカード",
    modeNormalHint: "日常チャットやロールプレイ向けの会話キャラクターカードを生成。",
    modeStory: "ストリーカード",
    modeStoryHint: "マルチアクトの章構成、分岐ポイント、ストリー進行指示を含む完全なプロット構造のカードを生成。",
    modeLabel: "カードタイプ",
    editWithAi: "AI 編集",
    editModalTitle: "AI 補助編集",
    editInstructionLabel: "変更内容を記述",
    editInstructionPlaceholder: "例：性格をもっと冷たく、名前をアリスに、ミステリアスな背景を追加…",
    startEdit: "編集開始",
    editing: "編集中…",
    acceptEdit: "変更を適用",
    discardEdit: "変更を破棄",
    editAccepted: "AI 編集を適用しました。",
    editDiscarded: "編集を破棄しました。",
    wrisChecking: "ログイン状態を確認中…",
    wrisSignedIn: "{name} としてログイン中。wris アカウントチャンネルを無料で使えます。",
    wrisLoginRequired: "wris アカウントチャンネルには wris.me へのログインが必要です。",
    wrisLoginAction: "wris アカウントでログイン",
    wrisQuota: "本日 {used}/{limit} 回使用、残り {remaining} 回（毎分 {rpm} 回まで）。",
    wrisExhausted: "本日の無料枠を使い切りました（1日 {limit} 回）。また明日。",
    wrisUnavailable: "無料チャンネルはまだ開放されていません。",
    wrisHint: "上流キーは wris.me のサーバー側で管理。ログインするだけで無料で使えます（設定不要）。モデルは 高 / 中 / 低 の 3 段階から選択。詳細は auth.wris.me のアカウントページへ。",
    tierHigh: "高（最高品質）",
    tierMedium: "中（バランス）",
    tierLow: "低（最速）"
  }
};

export function isUiLanguage(value: unknown): value is UiLanguage {
  return value === "zh-CN" || value === "en-US" || value === "ja-JP";
}

export function uiLocale(language: UiLanguage): string {
  return languageOptions.find((option) => option.value === language)?.locale ?? "zh-CN";
}
