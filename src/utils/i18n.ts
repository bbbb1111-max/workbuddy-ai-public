export type AppLanguage = 'zh-CN' | 'en-US';

const DICT = {
  'zh-CN': {
    menuEdit: '编辑(E)',
    menuWindow: '窗口(W)',
    menuHelp: '帮助(H)',
    menuAbout: '关于(A)',
    discoverApps: '发现应用',
    newTask: '新建任务',
    assistant: '专属助理',
    skills: '插件与技能',
    schedule: '定时任务',
    knowledge: '知识库',
    discover: '发现',
    pinned: '置顶',
    recent: '最近',
    groups: '分组',
    composerPlaceholder: '今天帮你做些什么？@ 添加上下文，/调用技能与指令',
    disclaimer: '内容由 AI 生成，请核实重要信息',
    enhance: '增强',
    configCustomModels: '配置自定义模型',
    notificationsTitle: '系统通知',
    markAllRead: '全部已读',
    clearAll: '清空',
    noNotifications: '暂无通知消息',
    welcomeTitle: '今天想一起推进哪项工作？',
    welcomeSubtitle: '输入 @ 挂载本地文件上下文，输入 / 呼出技能指令，或直接选一个起点开始。',
    scrollToBottom: '回到底部',
    settings: '设置',
  },
  'en-US': {
    menuEdit: 'Edit',
    menuWindow: 'Window',
    menuHelp: 'Help',
    menuAbout: 'About',
    discoverApps: 'Explore',
    newTask: 'New Task',
    assistant: 'Assistants',
    skills: 'Plugins & Skills',
    schedule: 'Schedules',
    knowledge: 'Knowledge Base',
    discover: 'Discover',
    pinned: 'Pinned',
    recent: 'Recent',
    groups: 'Groups',
    composerPlaceholder: 'What shall we build? Type @ for files, / for skill commands',
    disclaimer: 'AI-generated content may be inaccurate. Please verify important info.',
    enhance: 'Enhance',
    configCustomModels: 'Configure Custom Models',
    notificationsTitle: 'Notifications',
    markAllRead: 'Mark all read',
    clearAll: 'Clear',
    noNotifications: 'No notifications yet',
    welcomeTitle: 'What would you like to work on today?',
    welcomeSubtitle: 'Use @ to attach workspace files, / to invoke skills, or pick a starter below.',
    scrollToBottom: 'Back to bottom',
    settings: 'Settings',
  },
} as const;

export type I18nKey = keyof (typeof DICT)['zh-CN'];

export function t(lang: AppLanguage | undefined, key: I18nKey): string {
  const table = lang === 'en-US' ? DICT['en-US'] : DICT['zh-CN'];
  return table[key];
}
