#!/usr/bin/env node

import { existsSync, realpathSync } from "node:fs";
import {
  cp,
  mkdir,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { API_KEY_ENV_NAMES, resolveApiKey, runAuth } from "./lib/auth.mjs";

import {
  assertBilibiliFfmpegAvailable,
  downloadBilibiliVideoFromManifest,
} from "./lib/media/bilibili-download.mjs";
import { downloadPlatformMediaFromUrl } from "./lib/media/platform-download.mjs";
import { decryptWechatMediaCommand } from "./lib/media/wechat-decrypt.mjs";
import { saveTranscriptSrt, validateSrtOutputPath } from "./lib/media/transcript-srt.mjs";
import { buildHongguoDownloadRequest, downloadHongguoVideo } from "./lib/media/hongguo-download.mjs";
import { LIVE_PHOTO_API_URL, runLivePhotoJob } from "./lib/media/live-photo.mjs";
import {
  EXTENDED_COMMANDS, TOOL_CONTRACTS, buildExtendedCall, extendedCommandOptions,
  extendedHelp, findExtendedCommand,
} from "./lib/commands/extended.mjs";

export { decryptWechatMediaCommand };

const PACKAGE_NAME = "socialdatax-skills";
const PACKAGE_VERSION = "0.2.88";
const PACKAGE_SPEC = `${PACKAGE_NAME}@latest`;
const LOG_PREFIX = `[${PACKAGE_NAME}]`;
const MIN_NODE_VERSION = "20.18.1";
const HOMEPAGE_URL = "https://socialdatax.com";
const PRIMARY_API_KEY_ENV = "SOCIALDATAX_API_KEY";
const SOURCE_CLIENT_ENV = "SOCIALDATAX_SOURCE_CLIENT";
const SOURCE_PLATFORM_ENV = "SOCIALDATAX_SOURCE_PLATFORM";
const SOURCE_SKILL_ENV = "SOCIALDATAX_SOURCE_SKILL";
const SOURCE_CLIENT_ENV_NAMES = [SOURCE_CLIENT_ENV];
const SOURCE_PLATFORM_ENV_NAMES = [SOURCE_PLATFORM_ENV];
const SOURCE_SKILL_ENV_NAMES = [SOURCE_SKILL_ENV];
const SOURCE_CLIENT_HEADER = "X-SocialDataX-Client";
const SOURCE_PLATFORM_HEADER = "X-SocialDataX-Source-Platform";
const SOURCE_SKILL_HEADER = "X-SocialDataX-Source-Skill";
const SOURCE_ATTRIBUTION_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/;
export const TRANSCRIPT_JOB_DESCRIPTION_SUFFIX =
  "Returns transcript plus content context, not summary.";
const TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION =
  "提交后最多等待 240 秒；未完成时继续用对应 get-job 查询同一个 job_id 直到终态，不要重复提交.";
const TRANSCRIPT_GET_JOB_WAIT_DESCRIPTION =
  "Each call waits up to 240 seconds for the same job. If unfinished, continue querying the same job_id until is_terminal is true.";
const TRANSCRIPT_DEFAULT_MAX_WAIT_SECONDS = 1200;
const TRANSCRIPT_FALLBACK_POLL_SECONDS = 2;
const TRANSCRIPT_MCP_CALL_TIMEOUT_MS = 330_000;
const MCP_REQUEST_TIMEOUT_ERROR_CODE = -32001;

export function buildTranscriptJobDescription(subject) {
  return `Check ${subject} by job_id without starting a new task. ${TRANSCRIPT_GET_JOB_WAIT_DESCRIPTION} ${TRANSCRIPT_JOB_DESCRIPTION_SUFFIX}`;
}

const AVAILABLE_SKILLS = [
  {
    name: "socialdatax-content-research-assistant",
    summary:
      "Coordinate cross-platform content research across XHS, Douyin, Kuaishou, Bilibili, Weibo, Toutiao, Baidu Tieba, WeChat Channels, Zhihu, Instagram, X / Twitter, YouTube, and TikTok, plus WeChat Official Account article/account workflows, products, account balance and API docs.",
    emoji: "🔎",
  },
  {
    name: "media-search",
    summary:
      "Search XHS notes, Douyin and Kuaishou works, Bilibili videos/articles, Weibo and Toutiao posts, WeChat Channels videos, Zhihu content, Instagram posts, X / Twitter posts, YouTube videos, and TikTok posts by keyword. Also supports Baidu Tieba, Official Account articles, products, users, channels, and search suggestions.",
    emoji: "🔍",
  },
  {
    name: "media-detail",
    summary:
      "Read WeChat Official Account article details, body text, and statistics. Read structured content details and metrics for XHS, Douyin, Kuaishou, Bilibili, Weibo, Toutiao, Baidu Tieba, WeChat Channels, Zhihu, Instagram, X / Twitter, YouTube, and TikTok. Supports requested XHS 蒲公英 / Pugongying commercial note details, XHS/Douyin products, and Tieba forums.",
    emoji: "📄",
  },
  {
    name: "socialdatax-table-sync",
    summary: "Write selected social data, analysis results, or user-provided rows to Feishu, DingTalk, or WeCom tables.",
    emoji: "📋",
  },
  {
    name: "socialdatax-wecom-sync",
    summary: "Sync selected works, author profiles, or comments to bound WeCom Smart Sheets.",
    emoji: "📋",
  },
  {
    name: "media-comments",
    summary:
      "Fetch and analyze comments/replies for XHS, Douyin, Kuaishou, Bilibili, Weibo, Toutiao, Baidu Tieba, WeChat Channels, Zhihu, Instagram, X / Twitter, YouTube, TikTok, and Hongguo series reviews/replies, plus Official Account comments and XHS product reviews.",
    emoji: "💬",
  },
  {
    name: "media-transcript",
    summary:
      "Submit and check video speech-to-text transcript jobs for XHS, Douyin, Kuaishou, Weibo, and WeChat Channels, plus Bilibili, Zhihu, Instagram, X / Twitter, TikTok, and YouTube through direct CLI commands or hosted MCP tools.",
    emoji: "🎙️",
  },
  {
    name: "media-live-photo",
    summary: "Generate Apple Live Photo and Android Motion Photo files from one image.",
    emoji: "📷",
  },
  {
    name: "media-user-info",
    summary:
      "Retrieve creator profile information for XHS, Douyin, Kuaishou, Bilibili, Weibo, Toutiao, Baidu Tieba, WeChat Channels, Zhihu, Instagram, X / Twitter, YouTube channels, and TikTok, plus Official Account accounts and XHS 蒲公英 creator analytics.",
    emoji: "👤",
  },
  {
    name: "media-user-posts",
    summary:
      "Retrieve creator content lists for XHS, Douyin, Kuaishou, Bilibili, Weibo, Toutiao, Baidu Tieba, WeChat Channels, Zhihu, Instagram, X / Twitter, YouTube channels, and TikTok, including Douyin creator short-drama series.",
    emoji: "🗂️",
  },
  {
    name: "sensitive-check",
    summary:
      "Check text content for generic, XHS, Douyin, and Kuaishou sensitive-content risks.",
    emoji: "🛡️",
  },
];
const AVAILABLE_SKILL_NAMES = AVAILABLE_SKILLS.map((skill) => skill.name);
const BOOLEAN_OPTIONS = new Set([
  "all",
  "dryRun",
  "force",
  "includeReplies",
  "json",
  "keepTracks",
  "pretty",
]);
const DIRECT_BOOLEAN_OPTIONS = new Set([
  "all",
  "includeReplies",
  "keepTracks",
  "pretty",
]);
const DIRECT_META_OPTIONS = ["sourceClient", "sourcePlatform", "sourceSkill"];
const INSTALL_TARGETS = ["openclaw", "hermes", "agents", "codex", "claude-code", "claude"];
const VALID_SCOPES = ["user", "workspace", "shared"];
const XHS_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: [
    "keyword",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "sortType",
    "noteType",
    "publishTimeRange",
    "pretty",
  ],
  detail: ["noteId", "url", "pretty"],
  "pgy-detail": ["noteId", "url", "pretty"],
  comments: [
    "noteId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "sortType",
    "pretty",
  ],
  "sub-comments": [
    "noteId",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  "user-info": ["userId", "profileUrl", "pretty"],
  "user-posts": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "pretty",
  ],
  transcript: ["url", "noteId", "jobId", "maxWaitSeconds", "srtOutput", "pretty"],
  "download-media": ["url", "output", "outputDir", "proxy", "pretty"],
};
const XHS_DIRECT_ACTION_NAMES = Object.keys(XHS_DIRECT_ACTION_OPTIONS).join(", ");
const XHS_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  sortType: "--sort-type",
  noteType: "--note-type",
  publishTimeRange: "--publish-time-range",
  url: "--url",
  noteId: "--note-id",
  commentId: "--comment-id",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  sinceDays: "--since-days",
  all: "--all",
  includeReplies: "--include-replies",
  profileUrl: "--profile-url",
  userId: "--user-id",
  jobId: "--job-id",
  maxWaitSeconds: "--max-wait-seconds",
  srtOutput: "--srt-output",
  output: "--output",
  outputDir: "--output-dir",
  proxy: "--proxy",
};
const XHS_SEARCH_SORT_TYPES = [
  "general",
  "time_descending",
  "like_count_descending",
  "comment_count_descending",
  "collect_count_descending",
];
const XHS_COMMENT_SORT_TYPES = [
  "default",
  "time_descending",
  "like_count_descending",
];
const XHS_LEGACY_SEARCH_SORT_TYPE_ALIASES = {
  popularity_descending: "like_count_descending",
  comment_descending: "comment_count_descending",
  collect_descending: "collect_count_descending",
};
const DOUYIN_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: [
    "keyword",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "sortType",
    "publishTimeRange",
    "durationRange",
    "contentType",
    "pretty",
  ],
  detail: ["awemeId", "url", "pretty"],
  "share-link": ["awemeId", "url", "pretty"],
  comments: [
    "awemeId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  replies: [
    "awemeId",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  "user-info": ["secUserId", "profileUrl", "pretty"],
  "user-posts": [
    "secUserId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "pretty",
  ],
  "user-series": ["secUserId", "profileUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
  transcript: ["url", "awemeId", "jobId", "maxWaitSeconds", "srtOutput", "pretty"],
  "download-media": ["url", "output", "outputDir", "proxy", "pretty"],
};
const DOUYIN_DIRECT_ACTION_NAMES = Object.keys(DOUYIN_DIRECT_ACTION_OPTIONS).join(", ");
const DOUYIN_SEARCH_SORT_TYPES = ["general", "time_descending", "like_count_descending"];
const DOUYIN_SEARCH_PUBLISH_TIME_RANGES = ["all", "day", "week", "half_year"];
const DOUYIN_SEARCH_DURATION_RANGES = [
  "all",
  "under_1_minute",
  "one_to_five_minutes",
  "over_5_minutes",
];
const DOUYIN_SEARCH_CONTENT_TYPES = ["all", "video", "image"];
const DOUYIN_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  sinceDays: "--since-days",
  all: "--all",
  includeReplies: "--include-replies",
  sortType: "--sort-type",
  publishTimeRange: "--publish-time-range",
  durationRange: "--duration-range",
  contentType: "--content-type",
  url: "--url",
  profileUrl: "--profile-url",
  awemeId: "--aweme-id",
  commentId: "--comment-id",
  secUserId: "--sec-user-id",
  jobId: "--job-id",
  maxWaitSeconds: "--max-wait-seconds",
  srtOutput: "--srt-output",
  output: "--output",
  outputDir: "--output-dir",
  proxy: "--proxy",
};
const KUAISHOU_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: ["keyword", "pageToken", "pages", "all", "maxItems", "sinceDays", "pretty"],
  "user-search": ["keyword", "pageToken", "pages", "maxItems", "pretty"],
  detail: ["photoId", "url", "pretty"],
  comments: [
    "photoId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  replies: [
    "photoId",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  "user-info": ["userId", "profileUrl", "pretty"],
  "user-posts": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "pretty",
  ],
  transcript: ["url", "photoId", "jobId", "maxWaitSeconds", "srtOutput", "pretty"],
  "download-media": ["url", "output", "outputDir", "proxy", "pretty"],
};
const KUAISHOU_DIRECT_ACTION_NAMES = Object.keys(KUAISHOU_DIRECT_ACTION_OPTIONS).join(", ");
const KUAISHOU_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  sinceDays: "--since-days",
  all: "--all",
  includeReplies: "--include-replies",
  url: "--url",
  profileUrl: "--profile-url",
  photoId: "--photo-id",
  commentId: "--comment-id",
  userId: "--user-id",
  jobId: "--job-id",
  maxWaitSeconds: "--max-wait-seconds",
  srtOutput: "--srt-output",
  output: "--output",
  outputDir: "--output-dir",
  proxy: "--proxy",
};
const BILIBILI_DIRECT_ACTION_OPTIONS = {
  "search-videos": [
    "keyword",
    "pageToken",
    "pages",
    "maxItems",
    "sortType",
    "publishTimeRange",
    "publishTimeStartDate",
    "publishTimeEndDate",
    "durationRange",
    "pretty",
  ],
  "search-articles": [
    "keyword",
    "pageToken",
    "pages",
    "maxItems",
    "sortType",
    "category",
    "pretty",
  ],
  detail: ["contentId", "url", "pretty"],
  comments: [
    "contentId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sortType",
    "pretty",
  ],
  replies: [
    "commentObjectId",
    "commentObjectType",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "pretty",
  ],
  reactions: ["postId", "url", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["userId", "profileUrl", "pretty"],
  "user-videos": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sortType",
    "pretty",
  ],
  "user-articles": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "pretty",
  ],
  "user-dynamics": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "pretty",
  ],
  "download-media": ["url", "output", "outputDir", "ffmpegPath", "keepTracks", "pretty"],
  download: ["url", "output", "outputDir", "ffmpegPath", "keepTracks", "pretty"],
};
const BILIBILI_DIRECT_ACTION_NAMES = Object.keys(BILIBILI_DIRECT_ACTION_OPTIONS).join(", ");
const BILIBILI_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  sortType: "--sort-type",
  publishTimeRange: "--publish-time-range",
  publishTimeStartDate: "--publish-time-start-date",
  publishTimeEndDate: "--publish-time-end-date",
  durationRange: "--duration-range",
  category: "--category",
  contentId: "--content-id",
  url: "--url",
  commentObjectId: "--comment-object-id",
  commentObjectType: "--comment-object-type",
  commentId: "--comment-id",
  postId: "--post-id",
  userId: "--user-id",
  profileUrl: "--profile-url",
  output: "--output",
  outputDir: "--output-dir",
  ffmpegPath: "--ffmpeg-path",
};
const BILIBILI_VIDEO_SEARCH_SORT_TYPES = [
  "general",
  "view_count_descending",
  "time_descending",
  "danmaku_count_descending",
  "collect_count_descending",
];
const BILIBILI_ARTICLE_SEARCH_SORT_TYPES = [
  "general",
  "time_descending",
  "view_count_descending",
  "like_count_descending",
  "comment_count_descending",
];
const BILIBILI_ARTICLE_CATEGORIES = [
  "all",
  "animation",
  "gaming",
  "film_and_tv",
  "lifestyle",
  "hobbies",
  "light_novel",
  "technology",
  "notes",
];
const BILIBILI_PUBLISH_TIME_RANGES = ["all", "day", "week", "half_year"];
const BILIBILI_DURATION_RANGES = [
  "all",
  "under_10_minutes",
  "between_10_and_30_minutes",
  "between_30_and_60_minutes",
  "over_60_minutes",
];
const BILIBILI_COMMENT_SORT_TYPES = ["hot", "time_descending"];
const BILIBILI_USER_VIDEO_SORT_TYPES = [
  "time_descending",
  "view_count_descending",
  "collect_count_descending",
];
const ZHIHU_DIRECT_ACTION_OPTIONS = {
  "hot-list": ["pretty"],
  search: [
    "keyword",
    "pageToken",
    "pages",
    "maxItems",
    "contentType",
    "sortType",
    "publishTimeRange",
    "pretty",
  ],
  detail: ["contentUrl", "pretty"],
  comments: ["contentUrl", "pageToken", "pages", "all", "maxItems", "sortType", "pretty"],
  replies: ["contentUrl", "commentId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["profileUrl", "pretty"],
  "user-posts": ["profileUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
};
const ZHIHU_DIRECT_ACTION_NAMES = Object.keys(ZHIHU_DIRECT_ACTION_OPTIONS).join(", ");
const ZHIHU_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  contentType: "--content-type",
  sortType: "--sort-type",
  publishTimeRange: "--publish-time-range",
  contentUrl: "--content-url",
  commentId: "--comment-id",
  profileUrl: "--profile-url",
};
const ZHIHU_CONTENT_TYPES = ["all", "answer", "article", "video"];
const ZHIHU_SEARCH_SORT_TYPES = [
  "general",
  "upvote_count_descending",
  "time_descending",
];
const ZHIHU_PUBLISH_TIME_RANGES = [
  "all",
  "day",
  "week",
  "month",
  "three_months",
  "half_year",
  "year",
];
const ZHIHU_COMMENT_SORT_TYPES = ["default", "time_descending"];
const INSTAGRAM_DIRECT_ACTION_OPTIONS = {
  search: ["keyword", "pageToken", "pages", "maxItems", "pretty"],
  detail: ["postId", "postUrl", "pretty"],
  comments: ["postUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
  replies: ["postId", "commentId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["username", "profileUrl", "pretty"],
  "user-posts": ["username", "profileUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
};
const INSTAGRAM_DIRECT_ACTION_NAMES = Object.keys(INSTAGRAM_DIRECT_ACTION_OPTIONS).join(", ");
const INSTAGRAM_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  postId: "--post-id",
  postUrl: "--post-url",
  commentId: "--comment-id",
  username: "--username",
  profileUrl: "--profile-url",
};
const X_DIRECT_ACTION_OPTIONS = {
  search: ["keyword", "pageToken", "pages", "maxItems", "sortType", "pretty"],
  detail: ["postId", "postUrl", "pretty"],
  comments: ["postId", "postUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
  replies: ["postId", "commentId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["userId", "username", "profileUrl", "pretty"],
  "user-posts": [
    "userId",
    "username",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "pretty",
  ],
  "download-media": ["url", "output", "outputDir", "proxy", "pretty"],
};
const X_DIRECT_ACTION_NAMES = Object.keys(X_DIRECT_ACTION_OPTIONS).join(", ");
const X_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  sortType: "--sort-type",
  postId: "--post-id",
  postUrl: "--post-url",
  commentId: "--comment-id",
  userId: "--user-id",
  username: "--username",
  profileUrl: "--profile-url",
  url: "--url",
  output: "--output",
  outputDir: "--output-dir",
  proxy: "--proxy",
};
const X_SEARCH_SORT_TYPES = ["hot", "time_descending"];
const YOUTUBE_DIRECT_ACTION_OPTIONS = {
  search: [
    "keyword",
    "pageToken",
    "pages",
    "maxItems",
    "sortType",
    "videoType",
    "publishTimeRange",
    "durationRange",
    "pretty",
  ],
  detail: ["url", "pretty"],
  comments: ["url", "pageToken", "pages", "all", "maxItems", "sortType", "pretty"],
  replies: ["replyToken", "pageToken", "pages", "all", "maxItems", "pretty"],
  "channel-info": ["channelUrl", "pretty"],
  "user-posts": [
    "channelUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "videoType",
    "pretty",
  ],
};
const YOUTUBE_DIRECT_ACTION_NAMES = Object.keys(YOUTUBE_DIRECT_ACTION_OPTIONS).join(", ");
const YOUTUBE_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  sortType: "--sort-type",
  videoType: "--video-type",
  publishTimeRange: "--publish-time-range",
  durationRange: "--duration-range",
  url: "--url",
  replyToken: "--reply-token",
  channelUrl: "--channel-url",
};
const YOUTUBE_SEARCH_SORT_TYPES = [
  "general",
  "time_descending",
  "view_count_descending",
  "rating",
];
const YOUTUBE_SEARCH_VIDEO_TYPES = ["all", "video", "movie"];
const YOUTUBE_SEARCH_PUBLISH_TIME_RANGES = [
  "all",
  "last_hour",
  "today",
  "this_week",
  "this_month",
  "this_year",
];
const YOUTUBE_SEARCH_DURATION_RANGES = [
  "all",
  "under_4_min",
  "between_4_and_20_min",
  "over_20_min",
];
const YOUTUBE_COMMENT_SORT_TYPES = ["hot", "time_descending"];
const YOUTUBE_CHANNEL_VIDEO_TYPES = ["video", "short"];
const TIKTOK_DIRECT_ACTION_OPTIONS = {
  search: ["keyword", "pageToken", "pages", "maxItems", "contentType", "pretty"],
  detail: ["url", "pretty"],
  comments: ["postId", "url", "pageToken", "pages", "all", "maxItems", "pretty"],
  replies: ["postId", "commentId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["tiktokId", "profileUrl", "pretty"],
  "user-posts": ["tiktokId", "profileUrl", "pageToken", "pages", "all", "maxItems", "pretty"],
};
const TIKTOK_DIRECT_ACTION_NAMES = Object.keys(TIKTOK_DIRECT_ACTION_OPTIONS).join(", ");
const TIKTOK_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  contentType: "--content-type",
  url: "--url",
  postId: "--post-id",
  commentId: "--comment-id",
  tiktokId: "--tiktok-id",
  profileUrl: "--profile-url",
};
const TIKTOK_CONTENT_TYPES = ["all", "video", "image"];
const WEIBO_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: ["keyword", "pageToken", "pages", "all", "maxItems", "sinceDays", "pretty"],
  detail: ["postId", "postUrl", "pretty"],
  comments: [
    "postId",
    "postUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "sortType",
    "pretty",
  ],
  replies: [
    "postId",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  likers: ["postId", "pageToken", "pages", "all", "maxItems", "pretty"],
  reposts: ["postId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["userId", "profileUrl", "pretty"],
  "user-posts": [
    "userId",
    "profileUrl",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "pretty",
  ],
  transcript: ["postUrl", "postId", "jobId", "maxWaitSeconds", "srtOutput", "pretty"],
  "download-media": ["url", "output", "outputDir", "proxy", "pretty"],
};
const WEIBO_DIRECT_ACTION_NAMES = Object.keys(WEIBO_DIRECT_ACTION_OPTIONS).join(", ");
const WEIBO_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  sinceDays: "--since-days",
  all: "--all",
  includeReplies: "--include-replies",
  sortType: "--sort-type",
  postId: "--post-id",
  postUrl: "--post-url",
  commentId: "--comment-id",
  profileUrl: "--profile-url",
  userId: "--user-id",
  jobId: "--job-id",
  maxWaitSeconds: "--max-wait-seconds",
  srtOutput: "--srt-output",
  url: "--url",
  output: "--output",
  outputDir: "--output-dir",
  proxy: "--proxy",
};
const WEIBO_COMMENT_SORT_TYPES = ["hot", "time_descending"];
const TOUTIAO_USER_POST_CONTENT_TYPES = [
  "all",
  "article",
  "video",
  "micro_post",
];
const TOUTIAO_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: ["keyword", "pageToken", "pages", "maxItems", "pretty"],
  detail: ["postId", "url", "pretty"],
  comments: [
    "postId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  replies: ["commentId", "pageToken", "pages", "all", "maxItems", "pretty"],
  "user-info": ["userId", "profileUrl", "pretty"],
  "user-posts": [
    "userId",
    "profileUrl",
    "contentType",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "pretty",
  ],
};
const TOUTIAO_DIRECT_ACTION_NAMES = Object.keys(TOUTIAO_DIRECT_ACTION_OPTIONS).join(", ");
const TOUTIAO_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  all: "--all",
  includeReplies: "--include-replies",
  postId: "--post-id",
  url: "--url",
  commentId: "--comment-id",
  userId: "--user-id",
  profileUrl: "--profile-url",
  contentType: "--content-type",
};
const WECHAT_DIRECT_ACTION_OPTIONS = {
  "hot-search": ["pretty"],
  search: [
    "keyword",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "sortType",
    "durationRange",
    "pretty",
  ],
  detail: ["encryptedObjectId", "objectId", "url", "pretty"],
  article: ["url", "pretty"],
  "article-stats": ["url", "pretty"],
  comments: [
    "objectId",
    "objectNonceId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  replies: [
    "objectId",
    "objectNonceId",
    "commentId",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "includeReplies",
    "pretty",
  ],
  "user-info": ["userId", "url", "pretty"],
  "user-posts": [
    "userId",
    "url",
    "pageToken",
    "pages",
    "all",
    "maxItems",
    "sinceDays",
    "pretty",
  ],
  transcript: ["url", "encryptedObjectId", "jobId", "maxWaitSeconds", "srtOutput", "pretty"],
  "download-media": ["mediaUrl", "output", "pretty"],
  "decrypt-media": ["mediaUrl", "output", "pretty"],
};
const WECHAT_LOCAL_DIRECT_ACTIONS = new Set(["download-media", "decrypt-media"]);
const WECHAT_DIRECT_ACTION_NAMES = Object.keys(WECHAT_DIRECT_ACTION_OPTIONS).join(", ");
const WECHAT_SEARCH_SORT_TYPES = [
  "all",
  "time_descending",
  "collect_count_descending",
];
const WECHAT_SEARCH_DURATION_RANGES = [
  "all",
  "under_5_min",
  "between_5_and_20_min",
  "over_20_min",
];
const WECHAT_OPTION_DISPLAY_NAMES = {
  keyword: "--keyword",
  pageToken: "--page-token",
  pages: "--pages",
  maxItems: "--max-items",
  sinceDays: "--since-days",
  all: "--all",
  includeReplies: "--include-replies",
  sortType: "--sort-type",
  durationRange: "--duration-range",
  url: "--url",
  encryptedObjectId: "--encrypted-object-id",
  objectId: "--object-id",
  objectNonceId: "--object-nonce-id",
  commentId: "--comment-id",
  userId: "--user-id",
  jobId: "--job-id",
  mediaUrl: "--media-url",
  output: "--output",
  maxWaitSeconds: "--max-wait-seconds",
  srtOutput: "--srt-output",
};
const SENSITIVE_CHECK_DIRECT_ACTION_OPTIONS = {
  text: ["text", "platform", "pretty"],
};
const SENSITIVE_CHECK_DIRECT_ACTION_NAMES = Object.keys(
  SENSITIVE_CHECK_DIRECT_ACTION_OPTIONS
).join(", ");
const SENSITIVE_CHECK_PLATFORMS = ["generic", "xhs", "douyin", "kuaishou"];
const SENSITIVE_CHECK_OPTION_DISPLAY_NAMES = {
  text: "--text",
  platform: "--platform",
};
const REPO_TRACKED_PLATFORM_LISTINGS = new Set([
  "xhs",
  "douyin",
  "kuaishou",
  "bilibili",
  "weibo",
  "wechat",
  "zhihu",
  "instagram",
  "x",
  "youtube",
  "tiktok",
]);
const REPO_TRACKED_FUTURE_REGISTRY_DRAFTS = new Set(["xhs", "douyin"]);
const PLATFORMS = {
  xhs: {
    id: "xhs",
    displayName: "XHS / Xiaohongshu / RedNote",
    status: "public",
    registryName: "com.52choujiang/xhs-insights",
    futureRegistryName: "com.socialdatax/xhs-insights",
    endpoint: "https://mcp.socialdatax.com/xhs/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_XHS_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "XHS_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "xhs_get_share_info",
        description:
          "Read the sharer, note summary, and author from a Xiaohongshu short share link or full share text; use note detail tools for complete content. Share time is not included.",
      },
      {
        name: "xhs_get_search_hot_list",
        description:
          "Fetch the Xiaohongshu / XHS / RedNote search hot list with title and heat value.",
      },
      {
        name: "xhs_search_notes",
        description:
          "Search Xiaohongshu / XHS / RedNote notes by keyword with optional sort and filters.",
      },
      {
        name: "xhs_get_note_detail_by_note_url",
        description:
          "Resolve a note link, short link, or share text into structured details.",
      },
      {
        name: "xhs_get_note_detail_by_note_id",
        description: "Fetch structured note details by note ID.",
      },
      {
        name: "xhs_pgy_get_note_detail_by_note_id",
        description:
          "Read XHS 蒲公英 / Pugongying commercial note details by full note ID; 20 points per successful call, failures are not charged.",
      },
      {
        name: "xhs_pgy_get_note_detail_by_note_url",
        description:
          "Read XHS 蒲公英 / Pugongying commercial note details from a note URL, short link or share text; 20 points per successful call, failures are not charged.",
      },
      {
        name: "xhs_get_note_share_link_by_note_id",
        description: "根据小红书笔记 ID 获取完整分享内容和分享短链接。",
      },
      {
        name: "xhs_get_note_share_link_by_note_url",
        description: "根据小红书笔记链接、短链接或分享文案获取完整分享内容和分享短链接。",
      },
      {
        name: "xhs_get_note_comments_by_note_id",
        description:
          "Fetch paginated first-level comments by note ID.",
      },
      {
        name: "xhs_get_note_comments_by_note_url",
        description:
          "Fetch paginated first-level comments from a note URL, short link, or share text.",
      },
      {
        name: "xhs_get_note_sub_comments_by_comment_id",
        description:
          "Fetch paginated replies under a first-level comment by note ID and comment ID.",
      },
      {
        name: "xhs_get_user_info_by_user_id",
        description: "Fetch creator profile data by user ID.",
      },
      {
        name: "xhs_get_user_info_by_profile_url",
        description:
          "Resolve a profile link, short link, or share text into creator data.",
      },
      {
        name: "xhs_get_user_posted_notes_by_user_id",
        description: "Fetch a paginated list of notes published by a creator.",
      },
      {
        name: "xhs_get_user_posted_notes_by_profile_url",
        description:
          "Fetch creator notes from a profile link, short link, or share text.",
      },
      {
        name: "xhs_get_user_live_schedules_by_user_id",
        description: "根据用户 ID 读取该主播已发布的直播预告，返回计划时间和预约人数。只读取信息，不执行预约操作。",
      },
      {
        name: "xhs_get_user_live_schedules_by_profile_url",
        description: "根据主播主页链接、短链接或分享文案读取其已发布的直播预告，返回计划时间和预约人数。只读取信息，不执行预约操作。",
      },
      {
        name: "xhs_get_user_live_history_by_user_id",
        description: "根据用户 ID 读取该用户作为主播的历史直播记录，返回开播时间和讲解商品数。支持 page_token 翻页；历史记录不保证可播放回放。",
      },
      {
        name: "xhs_get_user_live_history_by_profile_url",
        description: "根据主播主页链接、短链接或分享文案读取其历史直播记录，返回开播时间和讲解商品数。支持 page_token 翻页；历史记录不保证可播放回放。",
      },
      {
        name: "xhs_submit_video_speech_text_by_note_url",
        description:
          `Submit a video note speech-to-text transcript task from a note link, short link, or share text; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "xhs_submit_video_speech_text_by_note_id",
        description:
          `Submit a video note speech-to-text transcript task from a note_id; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "xhs_get_video_speech_text_job",
        description:
          buildTranscriptJobDescription("a video note speech-to-text transcript job"),
      },
    ],
  },
  douyin: {
    id: "douyin",
    displayName: "Douyin / 抖音",
    status: "public",
    registryName: "com.52choujiang/douyin-insights",
    futureRegistryName: "com.socialdatax/douyin-insights",
    endpoint: "https://mcp.socialdatax.com/douyin/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_DOUYIN_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "DOUYIN_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "douyin_get_video_statistics",
        description: "Read play and interaction statistics for up to 50 Douyin work IDs.",
      },
      {
        name: "douyin_get_hot_search_list",
        description: "Fetch the current Douyin main hot search list.",
      },
      {
        name: "douyin_get_video_detail_by_aweme_id",
        description: "Fetch structured Douyin work details by aweme_id.",
      },
      {
        name: "douyin_get_video_detail_by_url",
        description: "Resolve a Douyin content page link, short link, or share text into structured details.",
      },
      {
        name: "douyin_get_video_share_link_by_url",
        description: "Generate a Douyin work share short link and copyable share text from a work page link, short link, or share text. Use the ID tool when aweme_id is known. To read work content, use a detail tool.",
      },
      {
        name: "douyin_get_video_share_link_by_aweme_id",
        description: "Generate a Douyin work share short link and copyable share text by aweme_id. Use a user-provided ID directly; no prior search or detail request is needed. To read work content, use a detail tool.",
      },
      {
        name: "douyin_get_video_comments_by_aweme_id",
        description: "Fetch paginated first-level comments by aweme_id.",
      },
      {
        name: "douyin_get_video_comments_by_url",
        description: "Fetch paginated first-level comments from a Douyin content page link, short link, or share text.",
      },
      {
        name: "douyin_get_video_comment_replies_by_comment_id",
        description: "Fetch paginated replies under a first-level Douyin comment; pass both aweme_id and comment_id, and use page_token to continue pagination.",
      },
      {
        name: "douyin_get_user_info_by_sec_user_id",
        description: "Fetch creator profile data by sec_user_id.",
      },
      {
        name: "douyin_get_user_info_by_profile_url",
        description: "Resolve a Douyin profile link, short link, or share text into creator profile data.",
      },
      {
        name: "douyin_get_user_posted_videos_by_sec_user_id",
        description: "Fetch a paginated list of works published by a creator.",
      },
      {
        name: "douyin_get_user_posted_videos_by_profile_url",
        description: "Fetch creator works from a profile link, short link, or share text.",
      },
      {
        name: "douyin_get_user_series_by_sec_user_id",
        description: "Fetch a paginated list of short-drama series published by a creator.",
      },
      {
        name: "douyin_get_user_series_by_profile_url",
        description: "Fetch creator short-drama series from a profile link, short link, or share text.",
      },
      {
        name: "douyin_search_videos",
        description:
          "Search Douyin works by keyword with optional page_token continuation and filters; do not pass page.",
      },
      {
        name: "douyin_submit_video_speech_text_by_video_url",
        description:
          `Submit a Douyin work video speech-to-text transcript task from a work page link, short link, or share text; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "douyin_submit_video_speech_text_by_aweme_id",
        description:
          `Submit a Douyin work video speech-to-text transcript task from an aweme_id; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "douyin_get_video_speech_text_job",
        description:
          buildTranscriptJobDescription("a Douyin video speech-to-text transcript job"),
      },
    ],
  },
  kuaishou: {
    id: "kuaishou",
    displayName: "Kuaishou / 快手 / Kwai",
    status: "public",
    registryName: "com.52choujiang/kuaishou-insights",
    futureRegistryName: "com.socialdatax/kuaishou-insights",
    endpoint: "https://mcp.socialdatax.com/kuaishou/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_KUAISHOU_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "KUAISHOU_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "kuaishou_get_hot_search_list",
        description: "Fetch the current Kuaishou / 快手 hot-search list.",
      },
      {
        name: "kuaishou_search_videos",
        description:
          "Search Kuaishou works by natural-language keyword with optional page_token continuation; do not pass page.",
      },
      {
        name: "kuaishou_search_users",
        description:
          "Search Kuaishou creators by keyword with optional page_token continuation; do not pass page.",
      },
      {
        name: "kuaishou_get_video_detail_by_photo_id",
        description: "Fetch structured Kuaishou work details when the caller already has a photo_id.",
      },
      {
        name: "kuaishou_get_video_detail_by_url",
        description: "Resolve a Kuaishou work page link, short link, or share text into structured work details.",
      },
      {
        name: "kuaishou_get_video_comments_by_photo_id",
        description: "Fetch paginated first-level comments when the caller already has a photo_id.",
      },
      {
        name: "kuaishou_get_video_comments_by_url",
        description: "Fetch paginated first-level comments directly from a Kuaishou work page link, short link, or share text.",
      },
      {
        name: "kuaishou_get_video_comment_replies_by_comment_id",
        description: "Fetch paginated replies under a first-level comment by photo_id and comment_id.",
      },
      {
        name: "kuaishou_get_user_info_by_user_id",
        description: "Fetch creator profile data when the caller already has a non-empty user_id.",
      },
      {
        name: "kuaishou_get_user_info_by_profile_url",
        description:
          "Resolve a Kuaishou profile link, including live/fw-user profile shares, short link, or share text into creator profile data; successful results return a reusable non-empty user_id.",
      },
      {
        name: "kuaishou_get_user_posted_videos_by_user_id",
        description:
          "Fetch a paginated list of works published by a creator when the caller already has a non-empty user_id.",
      },
      {
        name: "kuaishou_get_user_posted_videos_by_profile_url",
        description:
          "Fetch a paginated list of works published by a creator from a profile link, short link, or share text that resolves directly to a non-empty user_id; fw/user shares with a 3x-prefixed or numeric user_id in the path can be used directly; for live profiles or shares without a directly usable user_id, call creator profile first and use the returned non-empty user_id.",
      },
      {
        name: "kuaishou_submit_video_speech_text_by_video_url",
        description:
          `Submit a Kuaishou work video speech-to-text transcript task from a work page link, short link, or share text; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "kuaishou_submit_video_speech_text_by_photo_id",
        description:
          `Submit a Kuaishou work video speech-to-text transcript task from a photo_id; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "kuaishou_get_video_speech_text_job",
        description:
          buildTranscriptJobDescription("a Kuaishou video speech-to-text transcript job"),
      },
    ],
  },
  bilibili: {
    id: "bilibili",
    displayName: "Bilibili / 哔哩哔哩 / B站",
    status: "public",
    registryName: "com.52choujiang/bilibili-insights",
    futureRegistryName: "com.socialdatax/bilibili-insights",
    endpoint: "https://mcp.socialdatax.com/bilibili/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_BILIBILI_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "BILIBILI_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "bilibili_search_videos",
        description:
          "Search Bilibili videos by keyword with optional page_token continuation, sorting, publish-time, and duration filters.",
      },
      {
        name: "bilibili_search_articles",
        description:
          "Search Bilibili articles by keyword with optional page_token continuation, sorting, and category filters.",
      },
      {
        name: "bilibili_get_content_detail_by_id",
        description:
          "Fetch structured Bilibili video, article, or dynamic details by content_id.",
      },
      {
        name: "bilibili_get_content_detail_by_url",
        description:
          "Resolve a Bilibili video, article, dynamic, short link, or share text into structured content details.",
      },
      {
        name: "bilibili_get_video_download_links",
        description:
          "Fetch DASH video/audio download links and merge guidance for a Bilibili video URL.",
      },
      {
        name: "bilibili_get_content_comments_by_id",
        description:
          "Fetch paginated first-level comments for a Bilibili video, article, or dynamic by content_id.",
      },
      {
        name: "bilibili_get_content_comments_by_url",
        description:
          "Fetch paginated first-level comments from a Bilibili video, article, dynamic, short link, or share text.",
      },
      {
        name: "bilibili_get_content_comment_replies_by_comment_id",
        description:
          "Fetch paginated replies under a first-level Bilibili comment by comment object and comment_id.",
      },
      {
        name: "bilibili_get_content_likes_and_reposts_by_post_id",
        description:
          "Fetch paginated likes and reposts for a Bilibili article or dynamic by post_id.",
      },
      {
        name: "bilibili_get_content_likes_and_reposts_by_url",
        description:
          "Fetch paginated likes and reposts from a Bilibili article or dynamic URL, short link, or share text.",
      },
      {
        name: "bilibili_get_user_info_by_user_id",
        description: "Fetch Bilibili creator profile data by user_id.",
      },
      {
        name: "bilibili_get_user_info_by_profile_url",
        description:
          "Resolve a Bilibili profile link, short link, or share text into creator profile data.",
      },
      {
        name: "bilibili_get_user_posted_videos_by_user_id",
        description:
          "Fetch a paginated list of videos published by a Bilibili creator by user_id.",
      },
      {
        name: "bilibili_get_user_posted_videos_by_profile_url",
        description:
          "Fetch creator videos from a Bilibili profile link, short link, or share text.",
      },
      {
        name: "bilibili_get_user_posted_articles_by_user_id",
        description:
          "Fetch a paginated list of articles published by a Bilibili creator by user_id.",
      },
      {
        name: "bilibili_get_user_posted_articles_by_profile_url",
        description:
          "Fetch creator articles from a Bilibili profile link, short link, or share text.",
      },
      {
        name: "bilibili_get_user_posted_dynamics_by_user_id",
        description:
          "Fetch a paginated list of dynamics published by a Bilibili creator by user_id.",
      },
      {
        name: "bilibili_get_user_posted_dynamics_by_profile_url",
        description:
          "Fetch creator dynamics from a Bilibili profile link, short link, or share text.",
      },
    ],
  },
  weibo: {
    id: "weibo",
    displayName: "Weibo / 微博",
    status: "public",
    registryName: "com.52choujiang/weibo-insights",
    futureRegistryName: "com.socialdatax/weibo-insights",
    endpoint: "https://mcp.socialdatax.com/weibo/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_WEIBO_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "WEIBO_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "weibo_get_hot_search_list",
        description: "Fetch the current Weibo / 微博 hot-search list.",
      },
      {
        name: "weibo_search_posts",
        description:
          "Search Weibo posts by keyword with optional page_token continuation; do not pass page.",
      },
      {
        name: "weibo_get_post_detail_by_post_id",
        description: "Fetch structured Weibo post details when the caller already has a post_id.",
      },
      {
        name: "weibo_get_post_detail_by_post_url",
        description: "Resolve a Weibo post URL, short link, or share text into structured post details.",
      },
      {
        name: "weibo_get_post_comments_by_post_id",
        description:
          "Fetch paginated first-level comments by post_id with optional hot or newest-first sorting.",
      },
      {
        name: "weibo_get_post_comments_by_post_url",
        description:
          "Fetch paginated first-level comments from a Weibo post URL, short link, or share text with optional hot or newest-first sorting.",
      },
      {
        name: "weibo_get_post_comment_replies_by_comment_id",
        description: "Fetch paginated replies under a first-level comment by post_id and comment_id.",
      },
      {
        name: "weibo_get_post_liker_list_by_post_id",
        description: "Fetch a paginated list of users who liked a Weibo post by post_id.",
      },
      {
        name: "weibo_get_post_liker_list_by_post_url",
        description:
          "Fetch paginated users who liked a Weibo post from a post page link, short link, or share text.",
      },
      {
        name: "weibo_get_post_repost_list_by_post_id",
        description: "Fetch a paginated repost list for a Weibo post by post_id.",
      },
      {
        name: "weibo_get_post_repost_list_by_post_url",
        description:
          "Fetch paginated reposts for a Weibo post from a post page link, short link, or share text.",
      },
      {
        name: "weibo_get_user_info_by_user_id",
        description: "Fetch creator profile data when the caller already has a user_id.",
      },
      {
        name: "weibo_get_user_info_by_profile_url",
        description: "Resolve a Weibo user profile URL into creator profile data.",
      },
      {
        name: "weibo_get_user_posts_by_user_id",
        description: "Fetch a paginated list of posts published by a creator when the caller already has a user_id.",
      },
      {
        name: "weibo_get_user_posts_by_profile_url",
        description: "Fetch creator posts from a Weibo user profile URL.",
      },
      {
        name: "weibo_submit_video_speech_text_by_post_url",
        description:
          `Submit a Weibo video speech-to-text transcript task from a post URL, short link, or share text; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "weibo_submit_video_speech_text_by_post_id",
        description:
          `Submit a Weibo video speech-to-text transcript task from a post_id; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "weibo_get_video_speech_text_job",
        description:
          "Continue checking a Weibo video speech-to-text transcript job using a valid job_id supplied by the user, or a job_id returned from a submit tool, without creating a new task. " +
          `${TRANSCRIPT_GET_JOB_WAIT_DESCRIPTION} ${TRANSCRIPT_JOB_DESCRIPTION_SUFFIX}`,
      },
    ],
  },
  toutiao: {
    id: "toutiao",
    displayName: "Toutiao / 今日头条",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/toutiao/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_TOUTIAO_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "TOUTIAO_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "toutiao_get_hot_search_list",
        description: "Fetch the current Toutiao / 今日头条 hot-search list.",
      },
      {
        name: "toutiao_search_posts",
        description:
          "Search Toutiao posts by keyword with optional page_token continuation; do not pass page.",
      },
      {
        name: "toutiao_get_post_detail_by_post_id",
        description: "Fetch structured Toutiao post details when the caller already has a post_id.",
      },
      {
        name: "toutiao_get_post_detail_by_url",
        description:
          "Resolve a Toutiao content URL, short link, or share text into structured post details.",
      },
      {
        name: "toutiao_get_post_comments_by_post_id",
        description: "Fetch paginated first-level comments by Toutiao post_id.",
      },
      {
        name: "toutiao_get_post_comments_by_url",
        description:
          "Fetch paginated first-level comments from a Toutiao content URL, short link, or share text.",
      },
      {
        name: "toutiao_get_post_comment_replies_by_comment_id",
        description: "Fetch paginated replies under a first-level Toutiao comment by comment_id.",
      },
      {
        name: "toutiao_get_user_info_by_user_id",
        description: "Fetch Toutiao creator profile data when the caller already has a user_id.",
      },
      {
        name: "toutiao_get_user_info_by_profile_url",
        description:
          "Resolve a Toutiao user profile URL, short link, or share text into creator profile data.",
      },
      {
        name: "toutiao_get_user_posts_by_user_id",
        description:
          "Fetch a paginated list of posts published by a Toutiao creator when the caller already has a user_id; optional content_type is all, article, video, or micro_post.",
      },
      {
        name: "toutiao_get_user_posts_by_profile_url",
        description:
          "Fetch Toutiao creator posts from a user profile URL, short link, or share text; optional content_type is all, article, video, or micro_post.",
      },
    ],
  },
  wechat: {
    id: "wechat",
    displayName: "WeChat Content / 微信内容",
    status: "public",
    registryName: "com.52choujiang/wechat-channels-insights",
    futureRegistryName: "com.socialdatax/wechat-channels-insights",
    endpoint: "https://mcp.socialdatax.com/wechat/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_WECHAT_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "WECHAT_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "wechat_search_mp_image_posts",
        description: "按关键词搜索公众号贴图，支持综合、最新、最热排序和分页。",
      },
      {
        name: "wechat_get_mp_account_image_posts_by_account_id",
        description: "根据公众号账号 ID 获取发布的贴图列表，支持分页。",
      },
      {
        name: "wechat_get_hot_search_list",
        description: "Fetch the current WeChat Channels / 视频号 hot-search list.",
      },
      {
        name: "wechat_get_index",
        description: "Fetch daily WeChat Index trends for a keyword.",
      },
      {
        name: "wechat_search_mp_accounts",
        description: "Search WeChat Official Accounts by name or keyword.",
      },
      {
        name: "wechat_search_videos",
        description:
          "Search WeChat Channels / 视频号 videos by keyword with optional page_token continuation and filters; do not pass page.",
      },
      {
        name: "wechat_get_video_detail_by_encrypted_object_id",
        description: "Fetch structured video details when encrypted_object_id is already known.",
      },
      {
        name: "wechat_get_video_detail_by_object_id",
        description: "Fetch WeChat Channels work details when a numeric object_id is already known.",
      },
      {
        name: "wechat_get_video_detail_by_url",
        description:
          "Resolve a WeChat Channels / 视频号 video or image-post link or share text into structured work details.",
      },
      {
        name: "wechat_get_mp_article_detail_by_url",
        description:
          "Fetch WeChat Official Account / 微信公众号 article detail and body text from an article link or share text.",
      },
      {
        name: "wechat_get_mp_article_stats_by_url",
        description:
          "Fetch WeChat Official Account / 微信公众号 article reading and engagement statistics from an article link or share text.",
      },
      {
        name: "wechat_get_video_comments_by_object_id",
        description: "Fetch paginated first-level comments when object_id and object_nonce_id are known.",
      },
      {
        name: "wechat_get_video_comments_by_url",
        description: "Fetch paginated first-level comments from a WeChat Channels / 视频号 video link or share text.",
      },
      {
        name: "wechat_get_video_comment_replies_by_comment_id",
        description: "Fetch paginated replies under a first-level comment by object_id, object_nonce_id, and comment_id.",
      },
      {
        name: "wechat_get_user_info_by_user_id",
        description: "Fetch creator profile data when the v2_...@finder user_id is already known.",
      },
      {
        name: "wechat_get_user_info_by_url",
        description:
          "Resolve a WeChat Channels / 视频号 video or image-post link or share text into creator profile data.",
      },
      {
        name: "wechat_get_user_posted_videos_by_user_id",
        description: "Fetch a paginated list of videos and image posts published by a creator when the v2_...@finder user_id is already known.",
      },
      {
        name: "wechat_get_user_posted_videos_by_url",
        description:
          "Fetch creator videos and image posts from a WeChat Channels / 视频号 video or image-post link or share text.",
      },
      {
        name: "wechat_submit_video_speech_text_by_video_url",
        description:
          `Submit a WeChat Channels / 视频号 video speech-to-text transcript task from a video link or share text; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "wechat_submit_video_speech_text_by_encrypted_object_id",
        description:
          `Submit a WeChat Channels / 视频号 video speech-to-text transcript task from an encrypted_object_id; ${TRANSCRIPT_SUBMIT_WAIT_DESCRIPTION}`,
      },
      {
        name: "wechat_get_video_speech_text_job",
        description:
          "Continue checking a WeChat Channels / 视频号 video speech-to-text transcript job using a valid job_id supplied by the user, or a job_id returned from a submit tool, without creating a new task. " +
          `${TRANSCRIPT_GET_JOB_WAIT_DESCRIPTION} ${TRANSCRIPT_JOB_DESCRIPTION_SUFFIX}`,
      },
    ],
  },
  zhihu: {
    id: "zhihu",
    displayName: "Zhihu / 知乎",
    status: "public",
    registryName: "com.52choujiang/zhihu-insights",
    futureRegistryName: "com.socialdatax/zhihu-insights",
    endpoint: "https://mcp.socialdatax.com/zhihu/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_ZHIHU_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "ZHIHU_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "zhihu_get_hot_list",
        description: "Fetch the current Zhihu hot list.",
      },
      {
        name: "zhihu_search_content",
        description:
          "Search Zhihu public content by keyword with optional content type, sort, publish-time, and page_token filters.",
      },
      {
        name: "zhihu_get_content_detail_by_url",
        description:
          "Fetch structured Zhihu answer, article, or video details from a content URL.",
      },
      {
        name: "zhihu_get_content_comments_by_url",
        description:
          "Fetch paginated first-level comments from a Zhihu answer, article, or video URL.",
      },
      {
        name: "zhihu_get_comment_replies_by_url",
        description:
          "Fetch paginated replies under a first-level Zhihu comment by content URL and comment_id.",
      },
      {
        name: "zhihu_get_user_info_by_profile_url",
        description: "Fetch Zhihu creator profile data from a profile URL.",
      },
      {
        name: "zhihu_get_user_posted_articles_by_profile_url",
        description:
          "Fetch a paginated list of articles published by a Zhihu creator from a profile URL.",
      },
    ],
  },
  instagram: {
    id: "instagram",
    displayName: "Instagram",
    status: "public",
    registryName: "com.52choujiang/instagram-insights",
    futureRegistryName: "com.socialdatax/instagram-insights",
    endpoint: "https://mcp.socialdatax.com/instagram/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_INSTAGRAM_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "INSTAGRAM_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "instagram_search_posts",
        description:
          "Search Instagram public posts by keyword with optional page_token continuation.",
      },
      {
        name: "instagram_get_post_detail_by_post_id",
        description: "Fetch structured Instagram post details by post_id.",
      },
      {
        name: "instagram_get_post_detail_by_post_url",
        description:
          "Fetch structured Instagram post details from a post URL.",
      },
      {
        name: "instagram_get_post_comments_by_post_url",
        description:
          "Fetch paginated first-level comments from an Instagram post URL.",
      },
      {
        name: "instagram_get_post_comment_replies_by_comment_id",
        description:
          "Fetch paginated replies under a first-level Instagram comment by post_id and comment_id.",
      },
      {
        name: "instagram_get_user_info_by_username",
        description: "Fetch Instagram creator profile data by username.",
      },
      {
        name: "instagram_get_user_info_by_profile_url",
        description:
          "Fetch Instagram creator profile data from a profile URL.",
      },
      {
        name: "instagram_get_user_posts_by_username",
        description:
          "Fetch a paginated list of public posts by an Instagram creator username.",
      },
      {
        name: "instagram_get_user_posts_by_profile_url",
        description:
          "Fetch a paginated list of public posts by an Instagram creator profile URL.",
      },
    ],
  },
  x: {
    id: "x",
    displayName: "X / Twitter",
    status: "public",
    registryName: "com.52choujiang/x-insights",
    futureRegistryName: "com.socialdatax/x-insights",
    endpoint: "https://mcp.socialdatax.com/x/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_X_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "X_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "x_search_posts",
        description:
          "Search X public posts by keyword with hot or time_descending sorting and optional page_token continuation.",
      },
      {
        name: "x_get_post_detail_by_post_id",
        description: "Fetch structured X post details by post_id.",
      },
      {
        name: "x_get_post_detail_by_post_url",
        description: "Fetch structured X post details from a post URL.",
      },
      {
        name: "x_get_post_comments_by_post_id",
        description: "Fetch paginated first-level comments by X post_id.",
      },
      {
        name: "x_get_post_comments_by_post_url",
        description: "Fetch paginated first-level comments from an X post URL.",
      },
      {
        name: "x_get_post_comment_replies_by_comment_id",
        description:
          "Fetch paginated replies under a first-level X comment by post_id and comment_id.",
      },
      {
        name: "x_get_user_info_by_user_id",
        description: "Fetch X creator profile data by user_id.",
      },
      {
        name: "x_get_user_info_by_username",
        description: "Fetch X creator profile data by username.",
      },
      {
        name: "x_get_user_info_by_profile_url",
        description: "Fetch X creator profile data from a profile URL.",
      },
      {
        name: "x_get_user_posts_by_user_id",
        description:
          "Fetch a paginated list of public posts by an X creator user_id.",
      },
      {
        name: "x_get_user_posts_by_username",
        description:
          "Fetch a paginated list of public posts by an X creator username.",
      },
      {
        name: "x_get_user_posts_by_profile_url",
        description:
          "Fetch a paginated list of public posts by an X creator profile URL.",
      },
    ],
  },
  youtube: {
    id: "youtube",
    displayName: "YouTube",
    status: "public",
    registryName: "com.52choujiang/youtube-insights",
    futureRegistryName: "com.socialdatax/youtube-insights",
    endpoint: "https://mcp.socialdatax.com/youtube/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_YOUTUBE_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "YOUTUBE_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "youtube_search_videos",
        description:
          "Search YouTube public videos by keyword with optional sort, video type, publish-time, duration, and page_token filters.",
      },
      {
        name: "youtube_get_video_detail_by_url",
        description: "Fetch structured YouTube video details from a video URL.",
      },
      {
        name: "youtube_get_channel_info_by_url",
        description: "Fetch YouTube channel profile data from a channel URL.",
      },
      {
        name: "youtube_get_user_posted_videos_by_channel_url",
        description:
          "Fetch a paginated list of videos or Shorts published by a YouTube channel URL.",
      },
      {
        name: "youtube_get_video_comments_by_url",
        description:
          "Fetch paginated first-level comments from a YouTube video URL.",
      },
      {
        name: "youtube_get_video_comment_replies",
        description:
          "Fetch paginated YouTube comment replies by the first-level comment reply_token.",
      },
    ],
  },
  tiktok: {
    id: "tiktok",
    displayName: "TikTok",
    status: "public",
    registryName: "com.52choujiang/tiktok-insights",
    futureRegistryName: "com.socialdatax/tiktok-insights",
    endpoint: "https://mcp.socialdatax.com/tiktok/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIAL_MEDIA_TIKTOK_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
      "TIKTOK_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "tiktok_search_posts",
        description:
          "Search TikTok public posts by keyword with optional content type and page_token continuation.",
      },
      {
        name: "tiktok_get_post_detail_by_url",
        description:
          "Fetch structured TikTok video or image post details from a post URL.",
      },
      {
        name: "tiktok_get_post_comments_by_post_id",
        description: "Fetch paginated first-level comments by TikTok post_id.",
      },
      {
        name: "tiktok_get_post_comments_by_url",
        description:
          "Fetch paginated first-level comments from a TikTok post URL.",
      },
      {
        name: "tiktok_get_post_comment_replies",
        description:
          "Fetch paginated replies under a first-level TikTok comment by post_id and comment_id.",
      },
      {
        name: "tiktok_get_user_info_by_tiktok_id",
        description: "Fetch TikTok creator profile data by tiktok_id.",
      },
      {
        name: "tiktok_get_user_info_by_profile_url",
        description: "Fetch TikTok creator profile data from a profile URL.",
      },
      {
        name: "tiktok_get_user_posts_by_tiktok_id",
        description:
          "Fetch a paginated list of posts by a TikTok creator tiktok_id.",
      },
      {
        name: "tiktok_get_user_posts_by_profile_url",
        description:
          "Fetch a paginated list of posts by a TikTok creator profile URL.",
      },
      {
        name: "tiktok_submit_video_speech_text_by_url",
        description:
          "Submit a TikTok video speech-to-text transcript job from a video URL.",
      },
      {
        name: "tiktok_submit_video_speech_text_by_aweme_id",
        description:
          "Submit a TikTok video speech-to-text transcript job from an aweme_id.",
      },
      {
        name: "tiktok_get_video_speech_text_job",
        description: "Check a TikTok video speech-to-text transcript job by job_id.",
      },
    ],
  },
  dewu: {
    id: "dewu",
    displayName: "得物 / Dewu",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/dewu/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: ["SOCIALDATAX_DEWU_MCP_UPSTREAM_URL"],
    tools: [
      { name: "dewu_search_posts", description: "Search Dewu community posts." },
      { name: "dewu_get_post_detail_by_post_id", description: "Read a Dewu post by post ID." },
      { name: "dewu_get_post_detail_by_url", description: "Read a Dewu post by share URL or share text." },
      { name: "dewu_get_post_comments_by_post_id", description: "Read first-level Dewu comments by post ID." },
      { name: "dewu_get_post_comments_by_url", description: "Read first-level Dewu comments by share URL or share text." },
      { name: "dewu_get_post_comment_replies_by_comment_id", description: "Read replies to a Dewu post comment." },
      { name: "dewu_get_user_info_by_user_id", description: "Read a Dewu profile by user ID." },
      { name: "dewu_get_user_info_by_profile_url", description: "Read a Dewu profile by profile URL." },
      { name: "dewu_get_user_posts_by_user_id", description: "List posts published by a Dewu user ID." },
      { name: "dewu_get_user_posts_by_profile_url", description: "List posts published by a Dewu profile URL." },
    ],
  },
  heimao: {
    id: "heimao",
    displayName: "黑猫投诉 / Heimao",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/heimao/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: ["SOCIALDATAX_HEIMAO_MCP_UPSTREAM_URL"],
    tools: [
      { name: "heimao_search_complaints", description: "Search Heimao complaints by keyword." },
      { name: "heimao_get_complaint_detail_by_url", description: "Read a Heimao complaint and its handling history by URL." },
    ],
  },
  "live-photos": {
    id: "live-photos",
    displayName: "实况照片 / Live Photos",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/live-photos/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [],
    tools: [
      { name: "media_submit_live_photo_by_image_url", description: "Submit a Live Photo job from an image URL." },
      { name: "media_submit_live_photo_by_image_id", description: "Submit a Live Photo job from an uploaded image ID." },
      { name: "media_get_live_photo_job", description: "Read the status and output of a Live Photo job." },
    ],
  },
  facebook: {
    id: "facebook",
    displayName: "Facebook",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/facebook/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: ["SOCIALDATAX_FACEBOOK_MCP_UPSTREAM_URL"],
    tools: [
      { name: "facebook_search_posts", description: "Search Facebook posts by keyword." },
      { name: "facebook_search_users", description: "Search Facebook personal accounts or pages by name." },
      { name: "facebook_get_post_detail_by_post_id", description: "Read Facebook post details by post ID." },
      { name: "facebook_get_post_detail_by_post_url", description: "Read Facebook post or video details by URL." },
      { name: "facebook_get_user_info_by_user_id", description: "Read Facebook creator information by user ID." },
      { name: "facebook_get_user_info_by_profile_url", description: "Read Facebook creator information by profile URL." },
      { name: "facebook_get_user_posts_by_user_id", description: "List Facebook posts published by a user ID." },
      { name: "facebook_get_user_posts_by_profile_url", description: "List Facebook posts published by a profile URL." },
    ],
  },
  hongguo: {
    id: "hongguo", displayName: "红果 / Hongguo", status: "public",
    endpoint: "https://mcp.socialdatax.com/hongguo/mcp", apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: ["SOCIALDATAX_HONGGUO_MCP_UPSTREAM_URL", "SOCIAL_MEDIA_MCP_UPSTREAM_URL"],
    tools: [
      { name: "hongguo_get_video_comments_by_video_id", description: "Read single-episode comments using video_id; distinct from whole-series reviews." },
      { name: "hongguo_get_video_comments_by_video_url", description: "Read comments on the shared episode from a single-episode URL or share text." },
      { name: "hongguo_get_video_comment_replies_by_comment_id", description: "Read single-episode root-comment replies with video_id and comment_id; no level parameter." },
      { name: "hongguo_get_series_comments_by_series_id", description: "Read one page of Hongguo whole-series review business fields; continue with its complete next_page_token." },
      { name: "hongguo_get_series_comments_by_url", description: "Read one page of whole-series review business fields from a series share URL or full share text." },
      { name: "hongguo_get_series_comment_replies_by_comment_id", description: "Read Hongguo whole-series review replies or nested replies with level 2 or 3 and public page tokens." },
      { name: "hongguo_search_general", description: "Search Hongguo content with optional content-type filters and pagination." },
      { name: "hongguo_get_series_detail_by_series_id", description: "Get Hongguo series details and the complete episode list by series_id." },
      { name: "hongguo_get_series_detail_by_url", description: "Get Hongguo series details and the complete episode list from a share URL or share text." },
      { name: "hongguo_get_video_download_links_by_video_id", description: "Get encrypted single-episode resources and decryption information by video_id." },
      { name: "hongguo_get_video_download_links_by_video_url", description: "Get the shared Hongguo episode resources from a supported share URL or share text." },
    ],
  },
  wecom: {
    id: "wecom",
    displayName: "WeCom Smart Sheet / 企微智能表格",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/wecom/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: ["SOCIALDATAX_WECOM_MCP_UPSTREAM_URL"],
    tools: [
      { name: "wecom_get_template", description: "Get the WeCom template and worksheet binding links." },
      { name: "wecom_get_fields", description: "Get the writable fields in a bound WeCom worksheet." },
      { name: "wecom_write_record", description: "Write one record to a bound WeCom worksheet." },
      { name: "wecom_write_records", description: "Write up to 100 records to a bound WeCom worksheet." },
    ],
  },
  "sensitive-check": {
    id: "sensitive-check",
    displayName: "Sensitive Words Check / 敏感词检测",
    status: "public",
    endpoint: "https://mcp.socialdatax.com/sensitive-check/mcp",
    apiKeyEnv: API_KEY_ENV_NAMES,
    upstreamEnv: [
      "SOCIALDATAX_SENSITIVE_CHECK_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_SENSITIVE_CHECK_MCP_UPSTREAM_URL",
      "SOCIAL_MEDIA_MCP_UPSTREAM_URL",
    ],
    tools: [
      {
        name: "check_sensitive_text",
        description:
          "Check text content for generic, XHS, Douyin, or Kuaishou sensitive-content risks.",
      },
    ],
  },
};
for (const [id, displayName, path, upstreamEnv] of [
  ["haokan", "好看视频 / Haokan", "haokan", ["SOCIALDATAX_HAOKAN_MCP_UPSTREAM_URL"]],
  ["douban", "豆瓣 / Douban", "douban", ["SOCIALDATAX_DOUBAN_MCP_UPSTREAM_URL"]],
  ["tieba", "百度贴吧 / Baidu Tieba", "baidu-tieba", ["SOCIALDATAX_TIEBA_MCP_UPSTREAM_URL"]],
  ["docs", "SocialDataX API documentation", "docs", ["SOCIALDATAX_DOCS_MCP_UPSTREAM_URL"]],
  ["account", "SocialDataX account", "xhs", PLATFORMS.xhs.upstreamEnv],
]) {
  PLATFORMS[id] = { id, displayName, status: "public", endpoint: `https://mcp.socialdatax.com/${path}/mcp`,
    apiKeyEnv: API_KEY_ENV_NAMES, upstreamEnv, tools: [] };
}
for (const definition of EXTENDED_COMMANDS) {
  const platform = PLATFORMS[definition.platform];
  for (const name of definition.tools) {
    if (!platform.tools.some((tool) => tool.name === name)) {
      platform.tools.push({ name, description: TOOL_CONTRACTS[name].description });
    }
  }
}
const currentDir = dirname(fileURLToPath(import.meta.url));
let mcpSdkModules;

const cliArgs = process.argv.slice(2);
const command = cliArgs[0];

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return (
      realpathSync(fileURLToPath(import.meta.url)) ===
      realpathSync(resolve(process.argv[1]))
    );
  } catch {
    return fileURLToPath(import.meta.url) === resolve(process.argv[1]);
  }
}

async function main() {
  try {
    const extendedPlatform = command === "baidu-tieba" ? "tieba" : command;
    const parsed = parseCommandArgs(cliArgs.slice(1));
    const extended = findExtendedCommand(extendedPlatform, parsed.positional[0], parsed.options) ||
      (shouldPrintDirectHelp(parsed.options, parsed.positional)
        ? EXTENDED_COMMANDS.find((entry) => entry.platform === extendedPlatform && entry.action === parsed.positional[0])
        : undefined);
    if (extended || ["tieba", "haokan", "facebook", "douban", "heimao", "dewu", "account", "docs"].includes(extendedPlatform)) {
      await runExtendedDirectCommand(extendedPlatform, parsed, extended);
      return;
    }
    if (command === "auth") {
      await runAuth(cliArgs.slice(1));
    } else if (command === "install") {
      await installSkills(cliArgs.slice(1));
    } else if (command === "list") {
      listSkills();
    } else if (command === "doctor" || command === "verify") {
      printDoctor(cliArgs.slice(1));
    } else if (command === "live-photo") {
      await runLivePhotoDirectCommand(parsed);
    } else if (command === "wecom") {
      await runWecomDirectCommand(parsed);
    } else if (command === "xhs") {
      await runXhsDirectCommand(cliArgs.slice(1));
    } else if (command === "douyin") {
      await runDouyinDirectCommand(cliArgs.slice(1));
    } else if (command === "kuaishou") {
      await runKuaishouDirectCommand(cliArgs.slice(1));
    } else if (command === "hongguo") {
      await runHongguoDirectCommand(cliArgs.slice(1));
    } else if (command === "bilibili") {
      await runBilibiliDirectCommand(cliArgs.slice(1));
    } else if (command === "weibo") {
      await runWeiboDirectCommand(cliArgs.slice(1));
    } else if (command === "toutiao") {
      await runToutiaoDirectCommand(cliArgs.slice(1));
    } else if (command === "wechat") {
      await runWechatDirectCommand(cliArgs.slice(1));
    } else if (command === "zhihu") {
      await runZhihuDirectCommand(cliArgs.slice(1));
    } else if (command === "instagram") {
      await runInstagramDirectCommand(cliArgs.slice(1));
    } else if (command === "x") {
      await runXDirectCommand(cliArgs.slice(1));
    } else if (command === "youtube") {
      await runYoutubeDirectCommand(cliArgs.slice(1));
    } else if (command === "tiktok") {
      await runTikTokDirectCommand(cliArgs.slice(1));
    } else if (command === "sensitive-check") {
      await runSensitiveCheckDirectCommand(cliArgs.slice(1));
    } else if (command === "--platform" || command?.startsWith("--platform=") || command === "print-config") {
      printRemovedMcpConfigHelp(command);
      process.exitCode = 1;
    } else if (command === "--help" || command === "-h" || command === "help") {
      printHelp();
    } else if (!command) {
      printHelp();
    } else {
      console.error(`${LOG_PREFIX} Unknown command: ${command}`);
      console.error("");
      printHelp();
      process.exitCode = 1;
    }
  } catch (error) {
    if (error?.partialOutput) {
      console.log(JSON.stringify(error.partialOutput));
    }
    if (error?.structuredContent?.code === "pgy_commercial_data_unavailable") {
      console.error(JSON.stringify({
        code: error.structuredContent.code,
        message: error.structuredContent.message || error.message,
      }));
    } else {
      console.error(`${LOG_PREFIX} ${formatCliErrorMessage(error)}`);
    }
    process.exitCode = 1;
  }
}

async function runWecomDirectCommand({ options, positional }) {
  if (shouldPrintDirectHelp(options, positional) || !positional.length) {
    console.log("wecom template [--pretty]");
    console.log("wecom fields --target <binding name> [--pretty]");
    console.log("wecom write --target <binding name> --row-key <stable key> [--pretty] < values.json");
    console.log("wecom write-batch --target <binding name> [--pretty] < records.json");
    return;
  }
  const [action] = positional;
  const tools = {
    template: "wecom_get_template",
    fields: "wecom_get_fields",
    write: "wecom_write_record",
    "write-batch": "wecom_write_records",
  };
  if (positional.length !== 1 || !Object.hasOwn(tools, action)) {
    throw new Error("Use wecom template, wecom fields, wecom write, or wecom write-batch.");
  }
  const fields = action === "template" ? [] : ["target"];
  if (action === "write") fields.push("rowKey");
  validateKnownOptions(options, allowedDirectOptions([...fields, "pretty"]));
  validateFlagOption(options, "pretty", "--pretty");
  validateDirectMetaOptions(options);
  for (const field of fields) {
    requireOptionValue(options, field, `--${toKebabCase(field)}`);
    if (!options[field]?.trim()) throw new Error(`Provide --${toKebabCase(field)} for wecom ${action}.`);
  }

  const tool = tools[action];
  const toolArguments = {};
  if (action !== "template") toolArguments.target = options.target.trim();
  if (action === "write") {
    toolArguments.row_key = options.rowKey.trim();
    toolArguments.values = await readWecomStdin();
  } else if (action === "write-batch") {
    toolArguments.records = await readWecomStdin({ batch: true });
  }
  const operation = attachDirectMetadata(buildDirectOperation(action, { tool, toolArguments }, PLATFORMS.wecom), options);
  const data = await callDirectOperation(operation);
  console.log(JSON.stringify({ platform: "wecom", tool, data }, null, options.pretty ? 2 : 0));
}

async function readWecomStdin({ batch = false } = {}) {
  const error = batch
    ? "Pass a JSON array of 1 to 100 records via standard input."
    : "Pass a nonempty JSON object of field IDs and values via standard input.";
  if (process.stdin.isTTY) throw new Error(error);
  let text = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) text += chunk;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(error);
  }
  if (batch) {
    if (!Array.isArray(data) || data.length < 1 || data.length > 100) throw new Error(error);
  } else if (!data || typeof data !== "object" || Array.isArray(data) || !Object.keys(data).length) {
    throw new Error(error);
  }
  return data;
}

async function runLivePhotoDirectCommand({ options, positional }) {
  if (shouldPrintDirectHelp(options, positional) || !positional.length) {
    console.log("live-photo generate (--file <JPEG/PNG> | --url <image URL> | --image-id <image_id>) [--effect push|pan|diagonal] [--strength low|medium] [--pretty]");
    console.log("live-photo get --job-id <job_id> [--pretty]");
    return;
  }
  const [action] = positional;
  if (positional.length !== 1 || !["generate", "get"].includes(action)) {
    throw new Error("Use live-photo generate or live-photo get.");
  }
  const fields = action === "generate" ? ["file", "url", "imageId", "effect", "strength"] : ["jobId"];
  validateKnownOptions(options, allowedDirectOptions([...fields, "pretty"]));
  validateFlagOption(options, "pretty", "--pretty");
  for (const field of fields) {
    requireOptionValue(options, field, `--${toKebabCase(field)}`);
    if (options[field] !== undefined && !options[field].trim()) {
      throw new Error(`Missing value for --${toKebabCase(field)}.`);
    }
  }
  if (action === "generate" &&
      [options.file, options.url, options.imageId].filter(Boolean).length !== 1) {
    throw new Error("Provide exactly one of --file, --url, or --image-id.");
  }
  if (action === "get" && !options.jobId) throw new Error("Missing --job-id.");
  if (options.effect && !["push", "pan", "diagonal"].includes(options.effect)) {
    throw new Error("--effect must be push, pan, or diagonal.");
  }
  if (options.strength && !["low", "medium"].includes(options.strength)) {
    throw new Error("--strength must be low or medium.");
  }
  ensureSupportedNodeVersion();
  const data = await runLivePhotoJob({
    ...options, file: options.file ? resolve(expandHome(options.file)) : undefined,
    jobId: options.jobId?.trim(),
  }, {
    baseUrl: readFirstEnv(["SOCIALDATAX_LIVE_PHOTO_API_URL"]) || LIVE_PHOTO_API_URL,
    headers: directRequestHeaders(resolveSourceAttribution(options)),
    onSubmitted: (jobId) => {
      console.error(`${LOG_PREFIX} Live Photo job ${JSON.stringify(jobId)} submitted. Use live-photo get --job-id with this ID to resume.`);
    },
  });
  console.log(JSON.stringify(data, null, options.pretty ? 2 : 0));
}

async function runExtendedDirectCommand(platformId, { options, positional }, definition) {
  const showHelp = shouldPrintDirectHelp(options, positional);
  const action = ["help", "-h"].includes(positional[0]) ? undefined : positional[0];
  if (!definition && (!showHelp || action)) {
    const supported = EXTENDED_COMMANDS.filter((entry) => entry.platform === platformId).map((entry) => entry.action);
    throw new Error(`Unsupported ${platformId} command. Use ${supported.join(", ")}.`);
  }
  if (showHelp) {
    if (definition?.whenOption) printHelp();
    console.log(extendedHelp(platformId, action));
    return;
  }
  if (positional.length > 1) throw new Error(`Unexpected argument: ${positional[1]}`);
  validateKnownOptions(options, extendedCommandOptions(definition));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions(platformId, definition.action, options, definition.boundedPagination);
  validateDirectTranscriptOptions(definition.action, options);
  const operation = attachDirectMetadata(buildDirectOperation(
    definition.action, buildExtendedCall(definition, options), PLATFORMS[platformId]
  ), options);
  const data = await callDirectOperationWithOptions(operation, options);
  console.log(JSON.stringify({ platform: operation.platform.id, tool: operation.tool,
    arguments: operation.arguments, data }, null, options.pretty ? 2 : 0));
}

export function formatCliErrorMessage(error) {
  const message = error?.message || String(error);
  if (error?.structuredContent || error?.srtExportFailed) {
    return message;
  }
  if (isLocalDependencyInstallError(message)) {
    return `${message}
Local dependency/runtime/network/authorization issue, not a SocialDataX API key or business data error: install or restore the required CLI dependencies or Node.js runtime when missing, allow node/npm/npx and npm registry access, allow required local file or directory permissions, then retry the same command. 本地依赖/运行环境/网络/授权问题，不是 SocialDataX API Key 或业务数据返回错误：缺少依赖或 node/npm/npx 时请安装或启用当前 CLI 所需依赖/运行时；已有环境时允许当前 Agent 运行 node/npm/npx、访问 npm registry 和目标文件或目录权限，然后重试原命令；不要改用公开网页搜索替代 SocialDataX 数据。`;
  }
  return message;
}

function isLocalDependencyInstallError(message) {
  if (isWrappedSocialDataxDirectCallError(message)) {
    return false;
  }

  return (
    isMissingNodeDependencyError(message) ||
    /Node\.js \d+\.\d+\.\d+ or newer is required/i.test(message) ||
    isLocalFilesystemPermissionError(message) ||
    /npm ERR!.*\bENOTFOUND\b/i.test(message) ||
    (/\bENOSPC\b/i.test(message) &&
      /(?:npm|npx|socialdatax-skills|node_modules)/i.test(message)) ||
    (/\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT)\b/.test(message) &&
      /(?:npm|registry\.npmjs\.org|npm registry)/i.test(message)) ||
    (/(?:npm|registry\.npmjs\.org|npm registry)/i.test(message) &&
      /\b(?:E401|E403|401|403|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED|certificate)\b/i.test(message)) ||
    /\bnpx\b.*(?:EACCES|EPERM|ENOENT|permission|denied|not found|被拒绝)/i.test(message) ||
    /(?:EACCES|EPERM|ENOENT|permission|denied|not found|被拒绝).*\bnpx\b/i.test(message) ||
    /\bnpm\b.*(?:EACCES|EPERM|permission|denied|被拒绝)/i.test(message)
  );
}

function isLocalFilesystemPermissionError(message) {
  return (
    /\b(?:EACCES|EPERM)\b/i.test(message) &&
    /(?:permission|denied|operation not permitted|mkdir|open|copyfile|cp|scandir|rename|unlink|rmdir)/i.test(message) &&
    !/https?:\/\//i.test(message)
  );
}

function isWrappedSocialDataxDirectCallError(message) {
  return /Direct CLI call failed[\s\S]* at https?:\/\/\S+/i.test(message);
}

function isMissingNodeDependencyError(message) {
  return (
    /Cannot find (?:package|module)/i.test(message) &&
    (/(?:imported from|ERR_MODULE_NOT_FOUND)[\s\S]*(?:cli\.mjs|socialdatax-skills|node_modules)/i.test(message) ||
      /Cannot find module ['"][^'"]*node_modules[\\/]/i.test(message) ||
      /Require stack:[\s\S]*(?:cli\.mjs|socialdatax-skills)/i.test(message))
  );
}
function parseCommandArgs(args) {
  const options = {};
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }

    const optionText = arg.slice(2);
    const equalsIndex = optionText.indexOf("=");
    const rawKey =
      equalsIndex === -1 ? optionText : optionText.slice(0, equalsIndex);
    const inlineValue =
      equalsIndex === -1 ? undefined : optionText.slice(equalsIndex + 1);
    const key = rawKey.replace(/-([a-z0-9])/g, (_, char) => char.toUpperCase());
    if (BOOLEAN_OPTIONS.has(key)) {
      options[key] = inlineValue ?? true;
      continue;
    }

    if (inlineValue !== undefined) {
      options[key] = inlineValue;
      continue;
    }

    const next = args[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      options[key] = next;
      index += 1;
    } else {
      options[key] = true;
    }
  }
  return { options, positional };
}

function parseOptions(args) {
  return parseCommandArgs(args).options;
}

function toKebabCase(key) {
  return key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

function validateKnownOptions(options, allowedOptions) {
  for (const key of Object.keys(options)) {
    if (!allowedOptions.includes(key)) {
      throw new Error(`Unsupported option --${toKebabCase(key)}.`);
    }
  }
}

function shouldPrintDirectHelp(options, positional) {
  return (
    options.help !== undefined ||
    options.h !== undefined ||
    positional.includes("help") ||
    positional.includes("-h")
  );
}

function allowedDirectOptions(allowedOptions) {
  return [...allowedOptions, ...DIRECT_META_OPTIONS];
}

function requireOptionValue(options, key, displayName) {
  if (options[key] === true || options[key] === "") {
    throw new Error(`Missing value for ${displayName}.`);
  }
}

function validateFlagOption(options, key, displayName) {
  if (options[key] !== undefined && options[key] !== true) {
    throw new Error(`${displayName} does not take a value.`);
  }
}

function validateDownloadMediaDirectActionOptions(
  platform,
  options,
  allowedOptions,
  displayNames
) {
  validateKnownOptions(options, allowedOptions);
  validateFlagOption(options, "pretty", "--pretty");
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, displayNames[key]);
    }
  }
  if (!options.url) {
    throw new Error(`Missing --url for ${platform} download-media.`);
  }
  if (!options.output && !options.outputDir) {
    throw new Error(`Missing --output or --output-dir for ${platform} download-media.`);
  }
  if (options.output && options.outputDir) {
    throw new Error(
      `Use only one of --output or --output-dir for ${platform} download-media.`
    );
  }
}

function validateXhsDirectActionOptions(action, options) {
  const allowedOptions = XHS_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (action === "download-media") {
    validateDownloadMediaDirectActionOptions(
      "xhs",
      options,
      allowedOptions,
      XHS_OPTION_DISPLAY_NAMES
    );
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions("xhs", action, options);
  validateDirectTranscriptOptions(action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, XHS_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateDouyinDirectActionOptions(action, options) {
  const allowedOptions = DOUYIN_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (action === "download-media") {
    validateDownloadMediaDirectActionOptions(
      "douyin",
      options,
      allowedOptions,
      DOUYIN_OPTION_DISPLAY_NAMES
    );
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions("douyin", action, options);
  validateDirectTranscriptOptions(action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, DOUYIN_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateKuaishouDirectActionOptions(action, options) {
  const allowedOptions = KUAISHOU_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (action === "download-media") {
    validateDownloadMediaDirectActionOptions(
      "kuaishou",
      options,
      allowedOptions,
      KUAISHOU_OPTION_DISPLAY_NAMES
    );
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions("kuaishou", action, options);
  validateDirectTranscriptOptions(action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, KUAISHOU_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateBilibiliDirectActionOptions(action, options) {
  const allowedOptions = BILIBILI_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  if (action === "download" || action === "download-media") {
    validateFlagOption(options, "pretty", "--pretty");
    validateFlagOption(options, "keepTracks", "--keep-tracks");
    for (const key of allowedOptions) {
      if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
        requireOptionValue(options, key, BILIBILI_OPTION_DISPLAY_NAMES[key]);
      }
    }
    if (!options.url) {
      throw new Error(`Missing --url for bilibili ${action}.`);
    }
    if (!options.output && !options.outputDir) {
      throw new Error(`Missing --output or --output-dir for bilibili ${action}.`);
    }
    if (options.output && options.outputDir) {
      throw new Error(`Use only one of --output or --output-dir for bilibili ${action}.`);
    }
    return;
  }

  validateDirectPaginationOptions("bilibili", action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, BILIBILI_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateWeiboDirectActionOptions(action, options) {
  const allowedOptions = WEIBO_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (action === "download-media") {
    validateDownloadMediaDirectActionOptions(
      "weibo",
      options,
      allowedOptions,
      WEIBO_OPTION_DISPLAY_NAMES
    );
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions("weibo", action, options);
  validateDirectTranscriptOptions(action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, WEIBO_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateToutiaoDirectActionOptions(action, options) {
  validateMcpDirectActionOptions(
    "toutiao",
    action,
    options,
    TOUTIAO_DIRECT_ACTION_OPTIONS,
    TOUTIAO_OPTION_DISPLAY_NAMES
  );
}

function validateWechatDirectActionOptions(action, options) {
  const allowedOptions = WECHAT_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (WECHAT_LOCAL_DIRECT_ACTIONS.has(action)) {
    validateKnownOptions(options, allowedOptions);
    validateFlagOption(options, "pretty", "--pretty");
  } else {
    validateKnownOptions(options, allowedDirectOptions(allowedOptions));
    validateDirectMetaOptions(options);
    validateDirectPaginationOptions("wechat", action, options);
    validateDirectTranscriptOptions(action, options);
  }
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, WECHAT_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateSensitiveCheckDirectActionOptions(action, options) {
  const allowedOptions = SENSITIVE_CHECK_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateFlagOption(options, "pretty", "--pretty");
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, SENSITIVE_CHECK_OPTION_DISPLAY_NAMES[key]);
    }
  }
}

function validateMcpDirectActionOptions(
  platformId,
  action,
  options,
  actionOptions,
  displayNames
) {
  const allowedOptions = actionOptions[action];
  if (!allowedOptions) {
    return;
  }

  validateKnownOptions(options, allowedDirectOptions(allowedOptions));
  validateDirectMetaOptions(options);
  validateDirectPaginationOptions(platformId, action, options);
  for (const key of allowedOptions) {
    if (!DIRECT_BOOLEAN_OPTIONS.has(key)) {
      requireOptionValue(options, key, displayNames[key]);
    }
  }
}

function validateZhihuDirectActionOptions(action, options) {
  validateMcpDirectActionOptions(
    "zhihu",
    action,
    options,
    ZHIHU_DIRECT_ACTION_OPTIONS,
    ZHIHU_OPTION_DISPLAY_NAMES
  );
}

function validateInstagramDirectActionOptions(action, options) {
  validateMcpDirectActionOptions(
    "instagram",
    action,
    options,
    INSTAGRAM_DIRECT_ACTION_OPTIONS,
    INSTAGRAM_OPTION_DISPLAY_NAMES
  );
}

function validateXDirectActionOptions(action, options) {
  const allowedOptions = X_DIRECT_ACTION_OPTIONS[action];
  if (!allowedOptions) {
    return;
  }

  if (action === "download-media") {
    validateDownloadMediaDirectActionOptions(
      "x",
      options,
      allowedOptions,
      X_OPTION_DISPLAY_NAMES
    );
    return;
  }

  validateMcpDirectActionOptions(
    "x",
    action,
    options,
    X_DIRECT_ACTION_OPTIONS,
    X_OPTION_DISPLAY_NAMES
  );
}

function validateYoutubeDirectActionOptions(action, options) {
  validateMcpDirectActionOptions(
    "youtube",
    action,
    options,
    YOUTUBE_DIRECT_ACTION_OPTIONS,
    YOUTUBE_OPTION_DISPLAY_NAMES
  );
}

function validateTikTokDirectActionOptions(action, options) {
  validateMcpDirectActionOptions(
    "tiktok",
    action,
    options,
    TIKTOK_DIRECT_ACTION_OPTIONS,
    TIKTOK_OPTION_DISPLAY_NAMES
  );
}

function validateDirectMetaOptions(options) {
  if (options.sourceClient !== undefined) {
    requireOptionValue(options, "sourceClient", "--source-client");
    normalizeSourceAttribution(options.sourceClient, "--source-client");
  }
  if (options.sourcePlatform !== undefined) {
    requireOptionValue(options, "sourcePlatform", "--source-platform");
    normalizeSourceAttribution(options.sourcePlatform, "--source-platform");
  }
  if (options.sourceSkill !== undefined) {
    requireOptionValue(options, "sourceSkill", "--source-skill");
    normalizeSourceAttribution(options.sourceSkill, "--source-skill");
  }
}

function validateDirectPaginationOptions(platformId, action, options, boundedPagination = action === "search") {
  validateFlagOption(options, "pretty", "--pretty");
  validateFlagOption(options, "all", "--all");
  validateFlagOption(options, "includeReplies", "--include-replies");
  if (options.all && options.pages !== undefined) {
    throw new Error("Use only one of --all or --pages.");
  }
  if (options.pages !== undefined) {
    parsePositiveIntegerOption(options.pages, "--pages");
  }
  if (options.maxItems !== undefined) {
    parsePositiveIntegerOption(options.maxItems, "--max-items");
  }
  if (options.sinceDays !== undefined) {
    parseSinceDaysOption(options.sinceDays);
  }
  if (options.all && boundedPagination) {
    throw new Error(`--all is not supported for ${platformId} search. Use --pages instead.`);
  }
  if (options.includeReplies && action !== "comments") {
    throw new Error(`--include-replies is only supported for ${platformId} comments.`);
  }
}

function validateDirectTranscriptOptions(action, options) {
  if (action !== "transcript") {
    return;
  }
  if (options.maxWaitSeconds !== undefined) {
    parsePositiveIntegerOption(
      options.maxWaitSeconds,
      "--max-wait-seconds"
    );
  }
  if (options.srtOutput !== undefined &&
      (typeof options.srtOutput !== "string" || !options.srtOutput.trim())) {
    throw new Error("--srt-output requires a non-empty file path.");
  }
}

function parsePositiveIntegerOption(value, displayName) {
  const text = String(value);
  if (!/^\d+$/.test(text)) {
    throw new Error(`${displayName} must be an integer greater than or equal to 1.`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${displayName} must be an integer greater than or equal to 1.`);
  }
  return parsed;
}

function parseSinceDaysOption(value) {
  const text = String(value);
  if (!/^\d+$/.test(text)) {
    throw new Error("--since-days must be an integer between 1 and 365.");
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 365) {
    throw new Error("--since-days must be an integer between 1 and 365.");
  }
  return parsed;
}

function parseOptionalSinceDays(options) {
  return options.sinceDays === undefined
    ? undefined
    : parseSinceDaysOption(options.sinceDays);
}

function nativePublishTimeRangeForSinceDays(sinceDays) {
  if (sinceDays <= 1) {
    return "day";
  }
  if (sinceDays <= 7) {
    return "week";
  }
  if (sinceDays <= 180) {
    return "half_year";
  }
  return undefined;
}

function parseAllowedStringOption(value, displayName, allowedValues, label) {
  const normalized = String(value).trim();
  if (!allowedValues.includes(normalized)) {
    throw new Error(
      `Unsupported ${displayName} "${normalized}". Use one of: ${label}.`
    );
  }
  return normalized;
}

function parseSemanticOption(value, displayName, allowedValues, legacyAliases, label) {
  const normalized = String(value).trim();
  const canonical = legacyAliases[normalized] || normalized;
  if (!allowedValues.includes(canonical)) {
    throw new Error(
      `Unsupported ${displayName} "${normalized}". Use one of: ${label}.`
    );
  }
  return canonical;
}

function validateInstallTarget(target) {
  if (!INSTALL_TARGETS.includes(target)) {
    throw new Error(
      `Unsupported --target "${target}". Use one of: openclaw, hermes, agents, codex, claude-code, or claude.`
    );
  }
}

function parseNodeVersion(version) {
  return version
    .replace(/^v/, "")
    .split(".")
    .map((part) => Number.parseInt(part, 10));
}

function ensureSupportedNodeVersion() {
  const current = parseNodeVersion(process.versions.node);
  const minimum = parseNodeVersion(MIN_NODE_VERSION);
  for (let index = 0; index < minimum.length; index += 1) {
    const currentPart = current[index] || 0;
    const minimumPart = minimum[index] || 0;
    if (currentPart > minimumPart) {
      return;
    }
    if (currentPart < minimumPart) {
      throw new Error(
        `Node.js ${MIN_NODE_VERSION} or newer is required. Current version: ${process.version}.`
      );
    }
  }
}

function validateScope(scope) {
  if (!VALID_SCOPES.includes(scope)) {
    throw new Error(
      `Unsupported --scope "${scope}". Use one of: ${VALID_SCOPES.join(", ")}.`
    );
  }
}

function validateTargetScope(target, scope, hasCustomPath) {
  if (hasCustomPath) {
    return;
  }
  if (scope === "shared" && target !== "hermes") {
    throw new Error(
      '--scope shared is only supported with --target hermes. Use --target agents for the shared AgentSkills directory.'
    );
  }
}

function readFirstEnv(names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

function normalizeSourceAttribution(value, displayName) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) {
    return "";
  }
  if (!SOURCE_ATTRIBUTION_PATTERN.test(text)) {
    throw new Error(
      `${displayName} must be a lowercase skill slug using letters, numbers, and hyphens.`
    );
  }
  return text;
}

function resolveSourceAttribution(options = {}) {
  return {
    sourceClient:
      options.sourceClient !== undefined
        ? normalizeSourceAttribution(options.sourceClient, "--source-client")
        : normalizeSourceAttribution(
            readFirstEnv(SOURCE_CLIENT_ENV_NAMES) || PACKAGE_NAME,
            SOURCE_CLIENT_ENV
          ),
    sourcePlatform:
      options.sourcePlatform !== undefined
        ? normalizeSourceAttribution(options.sourcePlatform, "--source-platform")
        : normalizeSourceAttribution(
            readFirstEnv(SOURCE_PLATFORM_ENV_NAMES),
            SOURCE_PLATFORM_ENV
          ),
    sourceSkill:
      options.sourceSkill !== undefined
        ? normalizeSourceAttribution(options.sourceSkill, "--source-skill")
        : normalizeSourceAttribution(readFirstEnv(SOURCE_SKILL_ENV_NAMES), SOURCE_SKILL_ENV),
  };
}

function attachDirectMetadata(operation, options) {
  operation.sourceAttribution = resolveSourceAttribution(options);
  return operation;
}

function resolveUpstreamUrl(platform) {
  return readFirstEnv(platform.upstreamEnv) || platform.endpoint;
}

function expandHome(path) {
  if (!path || path === "~") {
    return homedir();
  }
  if (path.startsWith("~/")) {
    return join(homedir(), path.slice(2));
  }
  if (path.startsWith("~\\")) {
    return join(
      homedir(),
      ...path
        .slice(2)
        .split(/[\\/]+/)
        .filter(Boolean)
    );
  }
  return path;
}

function resolveInstallDir({ target, scope, customPath, skillName }) {
  if (customPath) {
    return resolve(expandHome(customPath));
  }

  switch (target) {
    case "openclaw":
      if (scope === "workspace") {
        return resolve(process.cwd(), "skills", skillName);
      }
      return join(
        process.env.OPENCLAW_SKILLS_DIR ||
          join(homedir(), ".openclaw", "workspace", "skills"),
        skillName
      );
    case "hermes":
      if (scope === "workspace") {
        return resolve(process.cwd(), "skills", skillName);
      }
      if (scope === "shared") {
        return join(homedir(), ".agents", "skills", skillName);
      }
      return join(homedir(), ".hermes", "skills", skillName);
    case "agents":
      if (scope === "workspace") {
        return resolve(process.cwd(), "skills", skillName);
      }
      return join(homedir(), ".agents", "skills", skillName);
    case "codex":
      if (scope === "workspace") {
        return resolve(process.cwd(), ".codex", "skills", skillName);
      }
      return join(homedir(), ".codex", "skills", skillName);
    case "claude-code":
    case "claude":
      if (scope === "workspace") {
        return resolve(process.cwd(), ".claude", "skills", skillName);
      }
      return join(homedir(), ".claude", "skills", skillName);
    default:
      throw new Error(
        "Missing or unsupported --target. Use openclaw, hermes, agents, codex, claude-code, or claude."
      );
  }
}

function resolveSkillNames(positional) {
  if (positional.length === 0) {
    return AVAILABLE_SKILL_NAMES;
  }

  for (const skillName of positional) {
    if (!AVAILABLE_SKILL_NAMES.includes(skillName)) {
      throw new Error(
        `Unsupported skill "${skillName}". Available skills: ${AVAILABLE_SKILL_NAMES.join(", ")}.`
      );
    }
  }
  return positional;
}

async function installSkills(args) {
  const { options, positional } = parseCommandArgs(args);
  validateKnownOptions(options, ["target", "scope", "path", "force", "dryRun"]);
  const target = options.target;
  const scope = options.scope || "user";
  requireOptionValue(options, "target", "--target");
  requireOptionValue(options, "scope", "--scope");
  requireOptionValue(options, "path", "--path");
  validateFlagOption(options, "force", "--force");
  validateFlagOption(options, "dryRun", "--dry-run");
  if (!target && !options.path) {
    throw new Error(
      "Missing --target. Use openclaw, hermes, agents, codex, claude-code, or claude; or provide --path."
    );
  }
  if (target) {
    validateInstallTarget(target);
  }
  validateScope(scope);
  validateTargetScope(target, scope, Boolean(options.path));
  const skillNames = resolveSkillNames(positional);
  const dryRun = Boolean(options.dryRun);
  const installed = [];

  for (const skillName of skillNames) {
    const destination = resolveInstallDestination({
      skillName,
      target,
      scope,
      path: options.path,
      usePathAsParent: skillNames.length > 1,
    });
    if (dryRun) {
      await validateInstallPlan({
        skillName,
        destination,
        force: options.force,
      });
    } else {
      await installOneSkill({
        skillName,
        destination,
        force: options.force,
      });
    }
    installed.push({ skillName, destination });
  }

  if (dryRun) {
    console.log(
      `Dry run: would install ${installed.length} skill${
        installed.length === 1 ? "" : "s"
      } for ${target || "custom"}:`
    );
    for (const item of installed) {
      const suffix = existsSync(item.destination)
        ? options.force
          ? " (would replace)"
          : " (exists)"
        : "";
      console.log(`- ${item.skillName}: ${item.destination}${suffix}`);
    }
    console.log("");
    console.log("No files were written.");
    console.log("No API key is required for dry-run.");
    console.log("No MCP server configuration would be changed.");
    return;
  }

  console.log(
    `Installed ${installed.length} skill${
      installed.length === 1 ? "" : "s"
    } for ${target || "custom"}:`
  );
  for (const item of installed) {
    console.log(`- ${item.skillName}: ${item.destination}`);
  }
  console.log("");
  console.log("SocialDataX CLI commands do not require MCP server setup.");
  if (installed.some(({ skillName }) => skillName === "socialdatax-table-sync")) {
    console.log("Writing to Feishu or DingTalk requires authorized tools for the target platform.");
  }
  console.log("No API key was stored by this installer.");
  console.log("No MCP server configuration was changed.");
  console.log("Installed files are Skill files only.");
  console.log("Authenticated SocialDataX CLI calls require an environment Key or a private CLI credential at runtime.");
  console.log("WeCom write commands send selected data to a bound worksheet.");
  console.log("Check existing credentials before configuring an API Key:");
  console.log(
    `  Run npx -y ${PACKAGE_SPEC} auth status in the Agent execution environment. Reuse readable existing credentials; Skill upgrades do not require login or credential migration.`
  );
  console.log(
    `  Only when credentials are missing, invalid, or the user explicitly requests a Key change, run npx -y ${PACKAGE_SPEC} auth login in your own terminal, or npx -y ${PACKAGE_SPEC} auth login --stdin for an already provided and authorized Key.`
  );
  printInstalledSkillAttributionNote();
}

function printInstalledSkillAttributionNote() {
  console.log("");
  console.log(
    "Direct CLI examples in installed SKILL.md files already include source attribution for agents."
  );
  console.log("No extra source attribution setup is required.");
}

function resolveInstallDestination({
  skillName,
  target,
  scope,
  path,
  usePathAsParent,
}) {
  const customPath = path && usePathAsParent ? join(expandHome(path), skillName) : path;
  return resolveInstallDir({
    target,
    scope,
    customPath,
    skillName,
  });
}

async function validateInstallPlan({ skillName, destination, force }) {
  const sourceDir = join(currentDir, "skills", skillName);

  if (!existsSync(sourceDir)) {
    throw new Error(
      `Skill source directory not found: ${sourceDir}. Reinstall ${PACKAGE_NAME}.`
    );
  }

  if (existsSync(destination) && !force) {
    throw new Error(
      `Skill already exists at ${destination}. Re-run with --force to replace it.`
    );
  }

  if (existsSync(destination) && force) {
    await ensureSafeToReplaceSkill(destination, skillName);
  }
}

async function installOneSkill({
  skillName,
  destination,
  force,
}) {
  const sourceDir = join(currentDir, "skills", skillName);

  if (!existsSync(sourceDir)) {
    throw new Error(
      `Skill source directory not found: ${sourceDir}. Reinstall ${PACKAGE_NAME}.`
    );
  }

  if (existsSync(destination) && !force) {
    throw new Error(
      `Skill already exists at ${destination}. Re-run with --force to replace it.`
    );
  }

  if (existsSync(destination) && force) {
    await ensureSafeToReplaceSkill(destination, skillName);
    await rm(destination, { recursive: true, force: true });
  }

  await mkdir(dirname(destination), { recursive: true });
  await cp(sourceDir, destination, { recursive: true });
}

async function ensureSafeToReplaceSkill(destination, skillName) {
  const destinationStats = await stat(destination);
  if (!destinationStats.isDirectory()) {
    throw new Error(
      `Refusing to replace ${destination}: existing path is not a skill directory. Remove it manually or choose a different --path.`
    );
  }

  const skillFile = join(destination, "SKILL.md");
  if (!existsSync(skillFile)) {
    throw new Error(
      `Refusing to replace ${destination}: existing directory does not contain SKILL.md. Remove it manually or choose a different --path.`
    );
  }

  const existingSkillName = extractSkillName(await readFile(skillFile, "utf8"));
  if (existingSkillName !== skillName) {
    throw new Error(
      `Refusing to replace ${destination}: existing SKILL.md is for "${existingSkillName || "unknown"}", not "${skillName}". Remove it manually or choose a different --path.`
    );
  }
}

function extractSkillName(markdown) {
  const frontmatterMatch = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!frontmatterMatch) {
    return undefined;
  }

  const nameMatch = frontmatterMatch[1].match(/^name:\s*["']?([^"'\n]+)["']?\s*$/m);
  return nameMatch?.[1]?.trim();
}

function listSkills() {
  console.log("\nAvailable skills:\n");
  for (const skill of AVAILABLE_SKILLS) {
    console.log(`  ${skill.emoji} ${skill.name}`);
    console.log(`     ${skill.summary}`);
    console.log();
  }
}

function buildDoctorReport() {
  const platforms = Object.values(PLATFORMS).map((platform) => {
    const endpoint = resolveUpstreamUrl(platform);
    const repoTrackedStandaloneListing = REPO_TRACKED_PLATFORM_LISTINGS.has(platform.id);
    return {
      id: platform.id,
      displayName: platform.displayName,
      repoTrackedStandaloneListing,
      registryName: repoTrackedStandaloneListing ? platform.registryName : undefined,
      futureRegistryName: repoTrackedStandaloneListing
        ? platform.futureRegistryName
        : undefined,
      endpoint,
      defaultEndpoint: platform.endpoint,
      endpointOverrideActive: endpoint !== platform.endpoint,
      transport: "streamable-http",
      tools: platform.tools.map((tool) => tool.name),
      toolDetails: platform.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
      })),
    };
  });
  return {
    package: {
      name: PACKAGE_NAME,
      version: PACKAGE_VERSION,
      homepage: HOMEPAGE_URL,
      license: "MIT",
      npmLifecycleScripts: [],
    },
    runtime: {
      currentNode: process.version,
      minimumNode: MIN_NODE_VERSION,
      recommendedNode: "22 LTS or newer",
    },
    install: {
      writes: "Skill files only",
      apiKeyStored: false,
      mcpConfigChanged: false,
      supportsDryRun: true,
    },
    security: {
      readOnly: true,
      directCliReadOnly: true,
      directCliMaySubmitAnalysisJobs: true,
      platformMcpMaySubmitAnalysisJobs: true,
      accountActions: false,
      readsLocalBrowserData: false,
      requiresApiKeyAtRuntime: true,
      apiKeyEnv: [PRIMARY_API_KEY_ENV],
    },
    platforms,
    platform: platforms.find((platform) => platform.id === "xhs"),
  };
}

function printDoctor(args) {
  const { options, positional } = parseCommandArgs(args);
  if (positional.length > 0) {
    throw new Error(`Unexpected argument: ${positional[0]}`);
  }
  validateKnownOptions(options, ["json"]);
  validateFlagOption(options, "json", "--json");
  const report = buildDoctorReport();

  if (options.json) {
    process.stdout.write(JSON.stringify(report, null, 2));
    process.stdout.write("\n");
    return;
  }

  console.log(`${PACKAGE_NAME} doctor`);
  console.log("");
  console.log(`Package: ${report.package.name}@${report.package.version}`);
  console.log(`Website: ${report.package.homepage}`);
  console.log(`License: ${report.package.license}`);
  console.log(`Node: current ${report.runtime.currentNode}; minimum ${report.runtime.minimumNode}; recommended ${report.runtime.recommendedNode}`);
  console.log("");
  console.log("Install safety:");
  console.log("- npm lifecycle scripts: none declared by this package.");
  console.log("- install writes Skill files only.");
  console.log("- install does not store API keys.");
  console.log("- install does not change MCP server configuration.");
  console.log("- install --dry-run previews destinations without writing files.");
  console.log("");
  console.log("Runtime data calls:");
  console.log("- social media content intelligence workflows.");
  console.log("- some commands submit bounded analysis jobs such as video speech-to-text transcript.");
  console.log("- WeCom write commands send selected data to a bound worksheet.");
  console.log("- no local browser data access.");
  console.log("- requires a readable API Key from existing environment configuration or a private CLI credential only when making authenticated data calls.");
  console.log("");
  console.log("Hosted MCP entries:");
  for (const platform of report.platforms) {
    console.log(`- ${platform.displayName}`);
    if (platform.repoTrackedStandaloneListing) {
      console.log(`  registry: ${platform.registryName}`);
    } else {
      console.log("  listing: hosted-only; no standalone Registry listing");
    }
    if (platform.futureRegistryName) {
      const futureLabel = REPO_TRACKED_FUTURE_REGISTRY_DRAFTS.has(platform.id)
        ? "future registry draft"
        : "reserved future namespace";
      console.log(`  ${futureLabel}: ${platform.futureRegistryName}`);
    }
    console.log(`  endpoint: ${platform.endpoint}`);
    if (platform.endpointOverrideActive) {
      console.log(`  default endpoint: ${platform.defaultEndpoint}`);
    }
    console.log(`  transport: ${platform.transport}`);
    console.log(`  tools: ${platform.tools.length}`);
  }
}

function printHelp() {
  console.log(`${PACKAGE_NAME}`);
  console.log("");
  console.log("Additional public capabilities (append --help for parameters and usage constraints):");
  for (const platform of [...new Set(EXTENDED_COMMANDS.map((entry) => entry.platform))]) {
    console.log(`  ${platform}: ${EXTENDED_COMMANDS.filter((entry) => entry.platform === platform).map((entry) => entry.action).join(", ")}`);
  }
  console.log("");
  console.log("Commands:");
  console.log(`  npx -y ${PACKAGE_SPEC} auth login [--stdin]`);
  console.log("      Save an API Key privately through hidden terminal input, or explicit --stdin for authorized automation; never pass it as an argument.");
  console.log(`  npx -y ${PACKAGE_SPEC} auth status`);
  console.log("      Check the effective CLI credential source without printing the Key or calling a paid tool.");
  console.log(`  npx -y ${PACKAGE_SPEC} live-photo --help`);
  console.log("      Generate Apple and Android Live Photos from an image or resume an existing job.");
  console.log(`  npx -y ${PACKAGE_SPEC} wecom --help`);
  console.log("      Get the WeCom template, read sheet fields, or write records to a bound sheet.");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs search --keyword "露营" --pretty`);
  console.log("      Call the XHS search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs search --keyword "露营" --since-days 7 --pages 2 --pretty`);
  console.log("      Search recent XHS results and keep items published in the last 7 days.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs hot-search --pretty`);
  console.log("      Call the XHS search hot list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs detail --note-id "<note_id>" --pretty`);
  console.log("      Call the XHS note detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs pgy-detail --note-id "<note_id>" --pretty`);
  console.log("      蒲公英 / Pugongying commercial details: 20 points per successful call; failures are not charged.");
  console.log("      Use --url instead of --note-id for a note link, short link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs comments --note-id "<note_id>" --pretty`);
  console.log("      Call the XHS comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs comments --note-id "<note_id>" --all --include-replies --pretty`);
  console.log("      Fetch all XHS first-level comments and nested replies.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} xhs sub-comments --note-id "<note_id>" --comment-id "<comment_id>" --pretty`
  );
  console.log("      Call the XHS comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs user-info --user-id "<user_id>" --pretty`);
  console.log("      Call the XHS creator profile tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs user-posts --user-id "<user_id>" --pretty`);
  console.log("      Call the XHS creator posts tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs user-posts --user-id "<user_id>" --since-days 30 --pretty`);
  console.log("      Fetch recent creator posts until the publish-time boundary is reached.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs transcript --url "<xhs_note_url_or_share_text>" --pretty`);
  console.log("      Submit or check an XHS video note speech-to-text transcript job.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} xhs download-media --url "<xhs_media_url>" --output-dir ./downloads --pretty`);
  console.log("      Save one XHS image or video media URL returned by detail to a local file.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin hot-search --pretty`);
  console.log("      Call the Douyin main hot search list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin search --keyword "露营" --pretty`);
  console.log("      Call the Douyin work search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin share-link --aweme-id "<aweme_id>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} douyin share-link --url "<work_url_or_share_text>" --pretty`);
  console.log("      Generate a share short link and copyable share text for a Douyin work.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin detail --aweme-id "<aweme_id>" --pretty`);
  console.log("      Call the Douyin work detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin comments --aweme-id "<aweme_id>" --pretty`);
  console.log("      Call the Douyin work comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin comments --aweme-id "<aweme_id>" --all --include-replies --pretty`);
  console.log("      Fetch all Douyin first-level comments and nested replies.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} douyin replies --aweme-id "<aweme_id>" --comment-id "<comment_id>" --pretty`
  );
  console.log("      Call the Douyin comment replies tool with aweme_id and comment_id; use page_token for pagination.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-info --sec-user-id "<sec_user_id>" --pretty`);
  console.log("      Call the Douyin creator profile tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-info --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Douyin creator profile tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-posts --sec-user-id "<sec_user_id>" --pretty`);
  console.log("      Call the Douyin creator works tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-posts --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Douyin creator works tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-series --sec-user-id "<sec_user_id>" --pretty`);
  console.log("      Call the Douyin creator short-drama series tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin user-series --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Douyin creator short-drama series tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin transcript --aweme-id "<aweme_id>" --pretty`);
  console.log("      Submit or check a Douyin video speech-to-text transcript job.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} douyin download-media --url "<douyin_media_url>" --output-dir ./downloads --pretty`);
  console.log("      Save one Douyin media URL returned by detail to a local file.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou hot-search --pretty`);
  console.log("      Call the Kuaishou hot-search list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou search --keyword "露营" --pretty`);
  console.log("      Call the Kuaishou work search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou user-search --keyword "露营" --pretty`);
  console.log("      Call the Kuaishou creator search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou detail --photo-id "<photo_id>" --pretty`);
  console.log("      Call the Kuaishou work detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou detail --url "<kuaishou_content_url_or_share_text>" --pretty`);
  console.log("      Call the Kuaishou work detail tool from a work link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou comments --photo-id "<photo_id>" --pretty`);
  console.log("      Call the Kuaishou work comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou comments --photo-id "<photo_id>" --all --include-replies --pretty`);
  console.log("      Fetch all Kuaishou first-level comments and nested replies.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou comments --url "<kuaishou_content_url_or_share_text>" --pretty`);
  console.log("      Call the Kuaishou work comments tool from a work link or share text.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} kuaishou replies --photo-id "<photo_id>" --comment-id "<comment_id>" --pretty`
  );
  console.log("      Call the Kuaishou comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou user-info --user-id "<user_id>" --pretty`);
  console.log("      Call the Kuaishou creator profile tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou user-info --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Kuaishou creator profile tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou user-posts --user-id "<user_id>" --pretty`);
  console.log("      Call the Kuaishou creator works tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou user-posts --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log(
    "      Call the Kuaishou creator works tool from a profile link or share text that resolves directly to a non-empty user_id."
  );
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou transcript --photo-id "<photo_id>" --pretty`);
  console.log("      Submit or check a Kuaishou video speech-to-text transcript job.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} kuaishou download-media --url "<kuaishou_media_url>" --output-dir ./downloads --pretty`);
  console.log("      Save one Kuaishou media URL returned by detail to a local file.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili search-videos --keyword "露营" --pretty`);
  console.log("      Call the Bilibili video search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili search-articles --keyword "露营" --pretty`);
  console.log("      Call the Bilibili article search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili detail --content-id "<content_id>" --pretty`);
  console.log("      Call the Bilibili content detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili comments --content-id "<content_id>" --pretty`);
  console.log("      Call the Bilibili content comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili replies --comment-object-id "<comment_object_id>" --comment-object-type 1 --comment-id "<comment_id>" --pretty`);
  console.log("      Call the Bilibili comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili reactions --url "<bilibili_opus_or_dynamic_url_or_share_text>" --pretty`);
  console.log("      Call the Bilibili opus/dynamic likes/reposts tool from an opus, dynamic, or t.bilibili.com link/share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili user-info --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Bilibili creator profile tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili user-videos --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Bilibili creator videos tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili user-articles --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Bilibili creator articles tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili user-dynamics --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Bilibili creator dynamics tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} bilibili download-media --url "<bilibili_video_url_or_share_text>" --output-dir ./downloads --pretty`);
  console.log("      Fetch Bilibili download links, save DASH tracks locally, and merge them with ffmpeg. Legacy alias: bilibili download.");
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo search --keyword "<keyword>" --content-types '["comic"]' --pages 2 --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo series-detail --series-id "<series_id>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo series-detail --url "<series_share_url_or_text>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo comments --series-id "<series_id>" --page-token "<page_token>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo replies --series-id "<series_id>" --comment-id "<comment_id>" --level 2 --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo comments --url "<series_share_url_or_text>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo video-comments --video-id "<video_id>" --pages 2 --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo video-comments --url "<episode_share_url_or_text>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo video-replies --video-id "<video_id>" --comment-id "<comment_id>" --page-token "<page_token>" --pretty`);
  console.log("  Comments require exactly one of --series-id or --url; replies still require --series-id and --comment-id.");
  console.log("  Hongguo whole-series reviews use comments/replies; --level 3 reads nested review replies. Single-episode comments use video-comments/video-replies, with no level parameter. Both use --page-token, --pages or --all; --include-replies is not supported.");
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo download-media --video-id "<video_id>" --definition 720p --output-dir ./downloads --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} hongguo download-media --url "<episode_share_url_or_text>" --output episode.mp4 --pretty`);
  console.log("      Fetch one episode, download and locally decrypt with FFmpeg. Omit --definition to use the first returned stream.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo hot-search --pretty`);
  console.log("      Call the Weibo hot-search list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo search --keyword "露营" --pretty`);
  console.log("      Call the Weibo post search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo detail --post-id "<post_id>" --pretty`);
  console.log("      Call the Weibo post detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo detail --post-url "<weibo_post_url_or_share_text>" --pretty`);
  console.log("      Call the Weibo post detail tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo comments --post-id "<post_id>" --pretty`);
  console.log("      Call the Weibo post comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo comments --post-url "<weibo_post_url_or_share_text>" --pretty`);
  console.log("      Call the Weibo post comments tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo replies --post-id "<post_id>" --comment-id "<comment_id>" --pretty`);
  console.log("      Call the Weibo comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo likers --post-id "<post_id>" --pretty`);
  console.log("      Call the Weibo post liker list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo reposts --post-id "<post_id>" --pretty`);
  console.log("      Call the Weibo post repost list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo user-info --user-id "<user_id>" --pretty`);
  console.log("      Call the Weibo creator profile tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo user-info --profile-url "<profile_url>" --pretty`);
  console.log("      Call the Weibo creator profile tool from a user profile URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo user-posts --user-id "<user_id>" --pretty`);
  console.log("      Call the Weibo creator posts tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo user-posts --profile-url "<profile_url>" --pretty`);
  console.log("      Call the Weibo creator posts tool from a user profile URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo transcript --post-url "<weibo_post_url_or_share_text>" --pretty`);
  console.log("      Submit or check a Weibo video speech-to-text transcript job.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} weibo download-media --url "<weibo_media_url>" --output-dir ./downloads --pretty`);
  console.log("      Save one Weibo image or video media URL returned by detail to a local file.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao hot-search --pretty`);
  console.log("      Call the Toutiao / 今日头条 hot-search list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao search --keyword "露营" --pretty`);
  console.log("      Call the Toutiao post search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao detail --post-id "<post_id>" --pretty`);
  console.log("      Call the Toutiao post detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao detail --url "<toutiao_content_url_or_share_text>" --pretty`);
  console.log("      Call the Toutiao post detail tool from a content link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao comments --post-id "<post_id>" --pretty`);
  console.log("      Call the Toutiao post comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao comments --post-id "<post_id>" --all --include-replies --pretty`);
  console.log("      Fetch all Toutiao first-level comments and nested replies.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao comments --url "<toutiao_content_url_or_share_text>" --pretty`);
  console.log("      Call the Toutiao post comments tool from a content link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao replies --comment-id "<comment_id>" --pretty`);
  console.log("      Call the Toutiao comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao user-info --user-id "<user_id>" --pretty`);
  console.log("      Call the Toutiao creator profile tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao user-info --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Toutiao creator profile tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao user-posts --user-id "<user_id>" --content-type video --pretty`);
  console.log("      Call the Toutiao creator posts tool directly with an optional post-type filter.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} toutiao user-posts --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Toutiao creator posts tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat hot-search --pretty`);
  console.log("      Call the WeChat Channels / 视频号 hot-search list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat search --keyword "露营" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 video search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat detail --encrypted-object-id "<encrypted_object_id>" --pretty`);
  console.log(`  npx -y ${PACKAGE_SPEC} wechat detail --object-id "<object_id>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 video detail tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat detail --url "<wechat_work_url_or_share_text>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 work detail tool from a video or image-post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat download-media --media-url "<video.video_url>" --output video.mp4`);
  console.log("      Save the WeChat Channels / 视频号 media URL returned by detail and locally decrypt when needed. Legacy alias: wechat decrypt-media.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat article --url "<mp_article_url_or_share_text>" --pretty`);
  console.log("      Call the WeChat Official Account / 微信公众号 article detail tool from an article link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat article-stats --url "<mp_article_url_or_share_text>" --pretty`);
  console.log("      Call the WeChat Official Account / 微信公众号 article statistics tool from an article link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat comments --object-id "<object_id>" --object-nonce-id "<object_nonce_id>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 video comments tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat comments --url "<wechat_video_url_or_share_text>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 video comments tool from a video link or share text.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} wechat replies --object-id "<object_id>" --object-nonce-id "<object_nonce_id>" --comment-id "<comment_id>" --pretty`
  );
  console.log("      Call the WeChat Channels / 视频号 comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat user-info --user-id "<v2_finder_user_id>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 creator profile tool with a v2_...@finder user_id.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat user-info --url "<wechat_work_url_or_share_text>" --pretty`);
  console.log("      Resolve a WeChat Channels / 视频号 video or image-post link or share text into creator profile data.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat user-posts --user-id "<v2_finder_user_id>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 creator videos and image posts tool with a v2_...@finder user_id.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat user-posts --url "<wechat_work_url_or_share_text>" --pretty`);
  console.log("      Call the WeChat Channels / 视频号 creator videos and image posts tool from a video or image-post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} wechat transcript --encrypted-object-id "<encrypted_object_id>" --pretty`);
  console.log("      Submit or check a WeChat Channels / 视频号 video speech-to-text transcript job.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu search --keyword "露营" --pretty`);
  console.log("      Call the Zhihu content search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu hot-list --pretty`);
  console.log("      Call the Zhihu hot list tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu detail --content-url "<zhihu_content_url_or_share_text>" --pretty`);
  console.log("      Call the Zhihu content detail tool from a content link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu comments --content-url "<zhihu_content_url_or_share_text>" --pretty`);
  console.log("      Call the Zhihu content comments tool from a content link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu replies --content-url "<zhihu_content_url_or_share_text>" --comment-id "<comment_id>" --pretty`);
  console.log("      Call the Zhihu comment replies tool from a content link and comment_id.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu user-info --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Zhihu creator profile tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} zhihu user-posts --profile-url "<profile_url_or_share_text>" --pretty`);
  console.log("      Call the Zhihu creator articles tool from a profile link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram search --keyword "camping" --pretty`);
  console.log("      Call the Instagram public post search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram detail --post-url "<instagram_post_url_or_share_text>" --pretty`);
  console.log("      Call the Instagram post detail tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram comments --post-url "<instagram_post_url_or_share_text>" --pretty`);
  console.log("      Call the Instagram post comments tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram replies --post-id "<post_id>" --comment-id "<comment_id>" --pretty`);
  console.log("      Call the Instagram comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram user-info --username "<username>" --pretty`);
  console.log("      Call the Instagram creator profile tool by username.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} instagram user-posts --username "<username>" --pretty`);
  console.log("      Call the Instagram creator posts tool by username.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x search --keyword "camping" --pretty`);
  console.log("      Call the X public post search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x detail --post-url "<x_post_url_or_share_text>" --pretty`);
  console.log("      Call the X post detail tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x comments --post-url "<x_post_url_or_share_text>" --pretty`);
  console.log("      Call the X post comments tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x replies --post-id "<post_id>" --comment-id "<comment_id>" --pretty`);
  console.log("      Call the X comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x user-info --username "<username>" --pretty`);
  console.log("      Call the X creator profile tool by username.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x user-posts --username "<username>" --pretty`);
  console.log("      Call the X creator posts tool by username.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} x download-media --url "<x_media_url>" --output-dir ./downloads --pretty`);
  console.log("      Save one X image or video media URL returned by search or detail to a local file.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube search --keyword "camping" --pretty`);
  console.log("      Call the YouTube public video search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube detail --url "<youtube_video_url>" --pretty`);
  console.log("      Call the YouTube video detail tool from a video URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube comments --url "<youtube_video_url>" --pretty`);
  console.log("      Call the YouTube video comments tool from a video URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube replies --reply-token "<reply_token>" --pretty`);
  console.log("      Call the YouTube comment replies tool with the returned reply_token.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube channel-info --channel-url "<youtube_channel_url>" --pretty`);
  console.log("      Call the YouTube channel profile tool from a channel URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} youtube user-posts --channel-url "<youtube_channel_url>" --pretty`);
  console.log("      Call the YouTube channel videos or Shorts tool from a channel URL.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok search --keyword "camping" --pretty`);
  console.log("      Call the TikTok public post search tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok detail --url "<tiktok_post_url_or_share_text>" --pretty`);
  console.log("      Call the TikTok post detail tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok comments --url "<tiktok_post_url_or_share_text>" --pretty`);
  console.log("      Call the TikTok post comments tool from a post link or share text.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok replies --post-id "<post_id>" --comment-id "<comment_id>" --pretty`);
  console.log("      Call the TikTok comment replies tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok user-info --tiktok-id "<tiktok_id>" --pretty`);
  console.log("      Call the TikTok creator profile tool by tiktok_id.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} tiktok user-posts --tiktok-id "<tiktok_id>" --pretty`);
  console.log("      Call the TikTok creator posts tool by tiktok_id.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} sensitive-check text --text "<content>" --platform xhs --pretty`);
  console.log("      Call the SocialDataX 敏感词检测 / 违禁词检查 text tool directly and print JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} list`);
  console.log("      List available skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} doctor`);
  console.log("      Print package safety and privacy summary without making data calls.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} doctor --json`);
  console.log("      Print the same summary as JSON.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install --target openclaw`);
  console.log("      Install all skills to ~/.openclaw/workspace/skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install --target openclaw --dry-run`);
  console.log("      Preview OpenClaw install destinations without writing files.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install media-search --target openclaw`);
  console.log("      Install only the search skill to ~/.openclaw/workspace/skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install media-user-info --target openclaw`);
  console.log("      Install only the creator profile skill to ~/.openclaw/workspace/skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-comments media-detail --target openclaw`
  );
  console.log("      Install multiple selected skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --target openclaw --scope workspace`
  );
  console.log("      Install one skill to ./skills/<skill-name>.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install media-search --target hermes`);
  console.log("      Install one skill to ~/.hermes/skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --target hermes --scope shared`
  );
  console.log("      Install one skill to ~/.agents/skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install media-search --target agents`);
  console.log("      Install one skill to ~/.agents/skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install media-search --target codex`);
  console.log("      Install one skill to ~/.codex/skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --target codex --scope workspace`
  );
  console.log("      Install one skill to ./.codex/skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --target claude-code`
  );
  console.log("      Install one skill to ~/.claude/skills.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --target claude-code --scope workspace`
  );
  console.log("      Install one skill to ./.claude/skills.");
  console.log("");
  console.log(`  npx -y ${PACKAGE_SPEC} install --path ~/.workbuddy/skills/`);
  console.log("      Install all skills under a custom WorkBuddy Skills parent directory.");
  console.log("");
  console.log(
    `  npx -y ${PACKAGE_SPEC} install media-search --path ~/.workbuddy/skills/media-search`
  );
  console.log("      Install one skill to a direct custom Skills directory.");
  console.log("");
  console.log("Available skills:");
  console.log(`  ${AVAILABLE_SKILL_NAMES.join(", ")}`);
  console.log("");
  console.log("Options:");
  console.log("  --keyword <text>");
  console.log("  --url <url-or-share-text>");
  console.log("      Content link, short link, or share text for URL-based detail/comment/article commands.");
  console.log("      For xhs/douyin/kuaishou/weibo download-media, pass one media URL returned by detail.");
  console.log("      For x download-media, pass one media URL returned by search or detail.");
  console.log("      For Douyin detail/comments, pass a content page link, not video.play_url.");
  console.log("  --media-url <video.video_url>");
  console.log("      WeChat detail result media URL for local download-media.");
  console.log("  --output <file>");
  console.log("      Output file path for download-media; legacy download/decrypt-media aliases remain supported.");
  console.log("  --output-dir <directory>");
  console.log("      Directory for download-media output when --output is omitted (WeChat requires --output).");
  console.log("  --proxy <http-or-https-proxy-url>");
  console.log("      Proxy for local download-media requests; otherwise HTTPS_PROXY, HTTP_PROXY, or ALL_PROXY is used when set.");
  console.log("  --ffmpeg-path <path>");
  console.log("      FFmpeg executable path for Bilibili or Hongguo download-media; defaults to ffmpeg.");
  console.log("  --keep-tracks");
  console.log("      Keep the downloaded Bilibili video and audio track files after merge.");
  console.log("  --note-id <note_id>");
  console.log("  --aweme-id <aweme_id>");
  console.log("  --photo-id <photo_id>");
  console.log("  --post-id <post_id>");
  console.log("  --post-url <post-url-or-share-text>");
  console.log("  --content-id <content_id>");
  console.log("  --content-url <content-url-or-share-text>");
  console.log("  --channel-url <youtube-channel-url>");
  console.log("  --reply-token <reply_token>");
  console.log("  --encrypted-object-id <encrypted_object_id>");
  console.log("  --job-id <job_id>");
  console.log("  --object-id <object_id>");
  console.log("  --object-nonce-id <object_nonce_id>");
  console.log("  --comment-id <comment_id>");
  console.log("  --comment-object-id <comment_object_id>");
  console.log("  --comment-object-type <comment_object_type>");
  console.log("      Bilibili replies require the first-level comment object id/type plus --comment-id.");
  console.log("  --profile-url <profile-url-or-share-text>");
  console.log("  --user-id <user_id>");
  console.log("  --sec-user-id <sec_user_id>");
  console.log("  --username <username>");
  console.log("  --tiktok-id <tiktok_id>");
  console.log("  --text <content>");
  console.log("      Text content for sensitive-check text.");
  console.log("  --platform <generic|xhs|douyin|kuaishou>");
  console.log("      Target platform for sensitive-check text; default is generic.");
  console.log("  --pages <number>");
  console.log("      Fetch and merge N pages from the current starting point for search, Kuaishou creator search, comments, replies, creator content lists, and creator series.");
  console.log("  --all");
  console.log("      Continue comments, replies, creator content lists, and creator series until next_page_token is empty; not supported for search.");
  console.log("  --max-items <number>");
  console.log("      Stop after collecting this many primary items.");
  console.log("  --since-days <1-365>");
  console.log("      Only for XHS, Douyin, Kuaishou, Weibo, and WeChat Channels search and creator content-list commands. Use platform publish-time filters where documented for other search commands.");
  console.log("  --srt-output <file>");
  console.log("      Save successful transcript segments as UTF-8 SRT; keep JSON output. Parent directory must exist and be writable; existing files are not overwritten.");
  console.log("  --max-wait-seconds <seconds>");
  console.log("      Maximum wait time for transcript submit or job lookup commands.");
  console.log("  --include-replies");
  console.log("      For XHS, Douyin, Kuaishou, Weibo, and WeChat Channels comments, also fetch nested second-level replies for each returned first-level comment.");
  console.log("  --sort-type <general|time_descending|like_count_descending|comment_count_descending|collect_count_descending>");
  console.log("      XHS sort meanings: general=default, time_descending=newest, like_count_descending=most liked, comment_count_descending=most commented, collect_count_descending=most collected.");
  console.log("  --sort-type <default|time_descending|like_count_descending>");
  console.log("      XHS comments sort meanings: default=platform default, time_descending=newest, like_count_descending=most liked.");
  console.log("  --note-type <all|image|video>  XHS search note type filter; default is all.");
  console.log("  --publish-time-range <all|day|week|half_year>");
  console.log("      XHS search publish-time filter; default is all.");
  console.log("  --sort-type <general|time_descending|like_count_descending>");
  console.log("      Douyin search sort; omit for default sort.");
  console.log("  --publish-time-range <all|day|week|half_year>");
  console.log("      Douyin publish-time filter; omit for no filter.");
  console.log("  --duration-range <all|under_1_minute|one_to_five_minutes|over_5_minutes>");
  console.log("      Douyin duration filter; omit for no duration filter.");
  console.log("  --content-type <all|video|image>");
  console.log("      Douyin content type filter; omit for all content types.");
  console.log("  --sort-type <general|view_count_descending|time_descending|danmaku_count_descending|collect_count_descending>");
  console.log("      Bilibili video search sort; omit for default sort.");
  console.log("  --sort-type <general|time_descending|view_count_descending|like_count_descending|comment_count_descending>");
  console.log("      Bilibili article search sort; omit for default sort.");
  console.log("  --sort-type <hot|time_descending>");
  console.log("      Bilibili comments sort; omit for default sort.");
  console.log("  --sort-type <time_descending|view_count_descending|collect_count_descending>");
  console.log("      Bilibili creator video-list sort; omit for default sort.");
  console.log("  --category <all|animation|gaming|film_and_tv|lifestyle|hobbies|light_novel|technology|notes>");
  console.log("      Bilibili article search category filter; default is all.");
  console.log("  --publish-time-range <all|day|week|half_year>");
  console.log("      Bilibili video search publish-time filter; omit for no filter.");
  console.log("  --publish-time-start-date <YYYY-MM-DD>");
  console.log("  --publish-time-end-date <YYYY-MM-DD>");
  console.log("      Bilibili video search exact date bounds; omit unless narrowing by date.");
  console.log("  --duration-range <all|under_10_minutes|between_10_and_30_minutes|between_30_and_60_minutes|over_60_minutes>");
  console.log("      Bilibili video search duration filter; omit for no duration filter.");
  console.log("  --content-type <all|answer|article|video>");
  console.log("      Zhihu search content type filter; omit for all content types.");
  console.log("  --sort-type <general|upvote_count_descending|time_descending>");
  console.log("      Zhihu search sort; omit for default sort.");
  console.log("  --sort-type <default|time_descending>");
  console.log("      Zhihu comments sort; omit for default sort.");
  console.log("  --publish-time-range <all|day|week|month|three_months|half_year|year>");
  console.log("      Zhihu search publish-time filter; omit for no filter.");
  console.log("  --sort-type <hot|time_descending>");
  console.log("      X search, Weibo comments, and YouTube comments sort; omit for default sort.");
  console.log("  --sort-type <general|time_descending|view_count_descending|rating>");
  console.log("      YouTube search sort; omit for default sort.");
  console.log("  --video-type <all|video|movie>");
  console.log("      YouTube search video type filter; omit for all video types.");
  console.log("  --video-type <video|short>");
  console.log("      YouTube channel videos filter; omit for default channel videos.");
  console.log("  --publish-time-range <all|last_hour|today|this_week|this_month|this_year>");
  console.log("      YouTube search publish-time filter; omit for no filter.");
  console.log("  --duration-range <all|under_4_min|between_4_and_20_min|over_20_min>");
  console.log("      YouTube search duration filter; omit for no duration filter.");
  console.log("  --content-type <all|video|image>");
  console.log("      TikTok search content type filter; omit for all content types.");
  console.log("  --content-type <all|article|video|micro_post>");
  console.log("      Toutiao creator post-list filter; omit for all creator posts.");
  console.log("  --page-token <token>");
  console.log("      Continue token-paginated commands with the complete returned next_page_token. For search, omit it on the first request.");
  console.log("  --source-client <slug>");
  console.log("      Attribution client slug for authenticated direct CLI calls; defaults to socialdatax-skills.");
  console.log("  --source-platform <slug>");
  console.log("      Attribution marketplace/platform slug for the current Agent Skill, such as modelscope or skillhub.");
  console.log("  --source-skill <slug>");
  console.log("      Attribute authenticated direct CLI calls to the current Agent Skill usage slug.");
  console.log("  --sort-type <all|time_descending|collect_count_descending>");
  console.log("      WeChat Channels / 视频号 search sort; collect_count_descending means hottest first / most collected first; omit for default sort.");
  console.log("  --duration-range <all|under_5_min|between_5_and_20_min|over_20_min>");
  console.log("      WeChat Channels / 视频号 duration filter; omit for no duration filter.");
  console.log("  --pretty            Pretty-print direct CLI JSON output.");
  console.log("  --json              Print doctor output as JSON.");
  console.log("  --target <openclaw|hermes|agents|codex|claude-code|claude>");
  console.log("      For install.");
  console.log("  --scope <user|workspace|shared>  shared is only for --target hermes.");
  console.log("  --path <directory>");
  console.log("      For install. Multiple/all skills: parent directory; one skill: skill destination directory.");
  console.log("  --dry-run           Preview install without writing files.");
  console.log("  --force              Replace an existing directory for the same skill.");
}

function printRemovedMcpConfigHelp(command) {
  console.error(`${LOG_PREFIX} ${command} is no longer supported by this skills package.`);
  console.error("");
  console.error("This package now installs AgentSkills and provides direct CLI data commands only.");
  console.error("For MCP client configuration, use existing repo-tracked platform MCP listings when available:");
  console.error("  com.52choujiang/xhs-insights");
  console.error("  com.52choujiang/douyin-insights");
  console.error("  com.52choujiang/kuaishou-insights");
  console.error("  com.52choujiang/weibo-insights");
  console.error("  com.52choujiang/wechat-channels-insights");
  console.error("  com.52choujiang/instagram-insights");
  console.error("  com.52choujiang/bilibili-insights");
  console.error("  com.52choujiang/zhihu-insights");
  console.error("  com.52choujiang/x-insights");
  console.error("  com.52choujiang/youtube-insights");
  console.error("  com.52choujiang/tiktok-insights");
  console.error("Repo-tracked future SocialDataX namespace draft files exist for:");
  console.error("  com.socialdatax/xhs-insights");
  console.error("  com.socialdatax/douyin-insights");
  console.error("Reserved future SocialDataX namespace names without draft files yet:");
  console.error("  com.socialdatax/kuaishou-insights");
  console.error("  com.socialdatax/weibo-insights");
  console.error("  com.socialdatax/wechat-channels-insights");
  console.error("  com.socialdatax/instagram-insights");
  console.error("  com.socialdatax/bilibili-insights");
  console.error("  com.socialdatax/zhihu-insights");
  console.error("  com.socialdatax/x-insights");
  console.error("  com.socialdatax/youtube-insights");
  console.error("  com.socialdatax/tiktok-insights");
  console.error("Sensitive Words Check is hosted-only and does not have a standalone Registry listing.");
  console.error("");
  console.error("Use hosted streamable HTTP when your client supports remote MCP:");
  console.error("  https://mcp.socialdatax.com/xhs/mcp");
  console.error("  https://mcp.socialdatax.com/douyin/mcp");
  console.error("  https://mcp.socialdatax.com/kuaishou/mcp");
  console.error("  https://mcp.socialdatax.com/bilibili/mcp");
  console.error("  https://mcp.socialdatax.com/weibo/mcp");
  console.error("  https://mcp.socialdatax.com/toutiao/mcp");
  console.error("  https://mcp.socialdatax.com/wechat/mcp");
  console.error("  https://mcp.socialdatax.com/zhihu/mcp");
  console.error("  https://mcp.socialdatax.com/instagram/mcp");
  console.error("  https://mcp.socialdatax.com/x/mcp");
  console.error("  https://mcp.socialdatax.com/youtube/mcp");
  console.error("  https://mcp.socialdatax.com/tiktok/mcp");
  console.error("  https://mcp.socialdatax.com/sensitive-check/mcp");
  console.error("");
  console.error("For command/stdio-only clients, use mcp-remote:");
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/xhs/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/douyin/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/kuaishou/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/bilibili/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/weibo/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/toutiao/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/wechat/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/zhihu/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/instagram/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/x/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/youtube/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/tiktok/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
  console.error(`  npx -y mcp-remote https://mcp.socialdatax.com/sensitive-check/mcp --header "Authorization: Bearer <${PRIMARY_API_KEY_ENV}>"`);
}

async function runXhsDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing XHS command. Use ${XHS_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateXhsDirectActionOptions(action, options);

  if (action === "download-media") {
    const data = await downloadPlatformMediaFromUrl("xhs", options.url, options, {
      env: process.env,
    });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildXhsOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runDouyinDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing Douyin command. Use ${DOUYIN_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateDouyinDirectActionOptions(action, options);

  if (action === "download-media") {
    const data = await downloadPlatformMediaFromUrl("douyin", options.url, options, {
      env: process.env,
    });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildDouyinOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runKuaishouDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing Kuaishou command. Use ${KUAISHOU_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateKuaishouDirectActionOptions(action, options);

  if (action === "download-media") {
    const data = await downloadPlatformMediaFromUrl("kuaishou", options.url, options, {
      env: process.env,
    });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildKuaishouOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runHongguoDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) { printHelp(); return; }
  if (positional[0] !== "download-media") throw new Error("Use hongguo search, series-detail, comments, replies, video-comments, video-replies, or download-media.");
  if (positional.length > 1) throw new Error(`Unexpected argument: ${positional[1]}`);
  const flags = ["videoId", "url", "definition", "output", "outputDir", "ffmpegPath", "pretty"];
  validateKnownOptions(options, allowedDirectOptions(flags));
  validateDirectMetaOptions(options);
  validateFlagOption(options, "pretty", "--pretty");
  for (const key of flags.filter(key => key !== "pretty")) requireOptionValue(options, key, `--${toKebabCase(key)}`);
  buildHongguoDownloadRequest(options);
  ensureSupportedNodeVersion();
  const data = await downloadHongguoVideo(options, {
    getLinks: request => callDirectOperation(attachDirectMetadata(
      buildDirectOperation("download-media", request, PLATFORMS.hongguo), options,
    )),
  });
  process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0) + "\n");
}

async function runBilibiliDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing Bilibili command. Use ${BILIBILI_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateBilibiliDirectActionOptions(action, options);

  if (action === "download" || action === "download-media") {
    await assertBilibiliDownloadLocalPreflight(options);
    const operation = attachDirectMetadata(
      buildBilibiliOperation(action, options),
      options
    );
    const manifest = await callDirectOperation(operation);
    const data = await downloadBilibiliVideoFromManifest(manifest, options);
    data.action = action;
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(
    buildBilibiliOperation(action, options),
    options
  );
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function assertBilibiliDownloadLocalPreflight(options) {
  if (options.output) {
    const outputPath = resolve(expandHome(options.output));
    const existingOutput = await stat(outputPath).catch((error) => {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        return undefined;
      }
      throw error;
    });
    if (existingOutput?.isDirectory()) {
      throw new Error("--output must be a file path for bilibili download.");
    }
    if (existingOutput) {
      throw new Error("Bilibili download output file already exists.");
    }
    await assertBilibiliParentDirectory(outputPath, "--output parent path");
  }

  if (options.outputDir) {
    const outputDir = resolve(expandHome(options.outputDir));
    const existingOutputDir = await stat(outputDir).catch((error) => {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") {
        return undefined;
      }
      throw error;
    });
    if (existingOutputDir && !existingOutputDir.isDirectory()) {
      throw new Error("--output-dir must be a directory for bilibili download.");
    }
    if (!existingOutputDir) {
      await assertBilibiliParentDirectory(outputDir, "--output-dir parent path");
    }
  }

  ensureSupportedNodeVersion();
  readDirectApiKey();
  await assertBilibiliFfmpegAvailable(options.ffmpegPath || "ffmpeg");
}

async function assertBilibiliParentDirectory(targetPath, displayName) {
  let currentPath = dirname(targetPath);
  while (true) {
    const existingParent = await stat(currentPath).catch((error) => {
      if (error?.code === "ENOENT") {
        return undefined;
      }
      if (error?.code === "ENOTDIR") {
        return { isDirectory: () => false };
      }
      throw error;
    });
    if (existingParent) {
      if (!existingParent.isDirectory()) {
        throw new Error(`${displayName} must be a directory for bilibili download.`);
      }
      return;
    }
    const nextPath = dirname(currentPath);
    if (nextPath === currentPath) {
      return;
    }
    currentPath = nextPath;
  }
}

async function runWeiboDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing Weibo command. Use ${WEIBO_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateWeiboDirectActionOptions(action, options);

  if (action === "download-media") {
    const data = await downloadPlatformMediaFromUrl("weibo", options.url, options, {
      env: process.env,
    });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildWeiboOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runToutiaoDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing Toutiao command. Use ${TOUTIAO_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateToutiaoDirectActionOptions(action, options);

  const operation = attachDirectMetadata(buildToutiaoOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runWechatDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing WeChat command. Use ${WECHAT_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateWechatDirectActionOptions(action, options);

  if (WECHAT_LOCAL_DIRECT_ACTIONS.has(action)) {
    const data = await decryptWechatMediaCommand({ ...options, command: action });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildWechatOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runMcpDirectCommand(
  args,
  { displayName, actionNames, validateActionOptions, buildOperation }
) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(`Missing ${displayName} command. Use ${actionNames}.`);
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateActionOptions(action, options);

  const operation = attachDirectMetadata(buildOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runZhihuDirectCommand(args) {
  await runMcpDirectCommand(args, {
    displayName: "Zhihu",
    actionNames: ZHIHU_DIRECT_ACTION_NAMES,
    validateActionOptions: validateZhihuDirectActionOptions,
    buildOperation: buildZhihuOperation,
  });
}

async function runInstagramDirectCommand(args) {
  await runMcpDirectCommand(args, {
    displayName: "Instagram",
    actionNames: INSTAGRAM_DIRECT_ACTION_NAMES,
    validateActionOptions: validateInstagramDirectActionOptions,
    buildOperation: buildInstagramOperation,
  });
}

async function runXDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(`Missing X command. Use ${X_DIRECT_ACTION_NAMES}.`);
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateXDirectActionOptions(action, options);

  if (action === "download-media") {
    const data = await downloadPlatformMediaFromUrl("x", options.url, options, {
      env: process.env,
    });
    process.stdout.write(JSON.stringify(data, null, options.pretty ? 2 : 0));
    process.stdout.write("\n");
    return;
  }

  const operation = attachDirectMetadata(buildXOperation(action, options), options);
  const data = await callDirectOperationWithOptions(operation, options);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    arguments: operation.arguments,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

async function runYoutubeDirectCommand(args) {
  await runMcpDirectCommand(args, {
    displayName: "YouTube",
    actionNames: YOUTUBE_DIRECT_ACTION_NAMES,
    validateActionOptions: validateYoutubeDirectActionOptions,
    buildOperation: buildYoutubeOperation,
  });
}

async function runTikTokDirectCommand(args) {
  await runMcpDirectCommand(args, {
    displayName: "TikTok",
    actionNames: TIKTOK_DIRECT_ACTION_NAMES,
    validateActionOptions: validateTikTokDirectActionOptions,
    buildOperation: buildTikTokOperation,
  });
}

async function runSensitiveCheckDirectCommand(args) {
  const { options, positional } = parseCommandArgs(args);
  if (shouldPrintDirectHelp(options, positional)) {
    printHelp();
    return;
  }
  const action = positional[0];
  if (!action) {
    throw new Error(
      `Missing sensitive-check command. Use ${SENSITIVE_CHECK_DIRECT_ACTION_NAMES}.`
    );
  }
  if (positional.length > 1) {
    throw new Error(`Unexpected argument: ${positional[1]}`);
  }
  validateSensitiveCheckDirectActionOptions(action, options);

  const operation = attachDirectMetadata(
    buildSensitiveCheckOperation(action, options),
    options
  );
  const data = await callDirectOperation(operation);
  const envelope = {
    platform: operation.platform.id,
    tool: operation.tool,
    data,
  };
  process.stdout.write(JSON.stringify(envelope, null, options.pretty ? 2 : 0));
  process.stdout.write("\n");
}

function buildXhsOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation("hot-search", {
        tool: "xhs_get_search_hot_list",
        toolArguments: {},
      });
    case "search":
      return buildDirectOperation("search", buildXhsSearchCall(options));
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "noteId",
          urlOption: "url",
          idTool: "xhs_get_note_detail_by_note_id",
          urlTool: "xhs_get_note_detail_by_note_url",
          idArgument: "note_id",
          urlArgument: "note_url",
          idDisplay: "--note-id",
          urlDisplay: "--url",
        })
      );
    case "pgy-detail":
      return buildDirectOperation(
        "pgy-detail",
        buildOneOfCall(options, {
          idOption: "noteId",
          urlOption: "url",
          idTool: "xhs_pgy_get_note_detail_by_note_id",
          urlTool: "xhs_pgy_get_note_detail_by_note_url",
          idArgument: "note_id",
          urlArgument: "note_url",
          idDisplay: "--note-id",
          urlDisplay: "--url",
        })
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "noteId",
          urlOption: "url",
          idTool: "xhs_get_note_comments_by_note_id",
          urlTool: "xhs_get_note_comments_by_note_url",
          idArgument: "note_id",
          urlArgument: "note_url",
          idDisplay: "--note-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
          extraArguments: buildXhsCommentsExtraArguments(options),
        })
      );
    case "sub-comments":
      return buildDirectOperation(
        "sub-comments",
        buildXhsSubCommentsCall(options)
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "xhs_get_user_info_by_user_id",
          urlTool: "xhs_get_user_info_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
        })
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "xhs_get_user_posted_notes_by_user_id",
          urlTool: "xhs_get_user_posted_notes_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        })
      );
    case "transcript":
      return buildDirectOperation(
        "transcript",
        buildTranscriptCall(options, {
          urlOption: "url",
          idOption: "noteId",
          jobOption: "jobId",
          urlTool: "xhs_submit_video_speech_text_by_note_url",
          idTool: "xhs_submit_video_speech_text_by_note_id",
          jobTool: "xhs_get_video_speech_text_job",
          urlArgument: "note_url",
          idArgument: "note_id",
          jobArgument: "job_id",
          urlDisplay: "--url",
          idDisplay: "--note-id",
          jobDisplay: "--job-id",
        })
      );
    default:
      throw new Error(
        `Unsupported XHS command "${action}". Use ${XHS_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildDouyinOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation(
        "hot-search",
        {
          tool: "douyin_get_hot_search_list",
          toolArguments: {},
        },
        PLATFORMS.douyin
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildDouyinSearchCall(options),
        PLATFORMS.douyin
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "awemeId",
          urlOption: "url",
          idTool: "douyin_get_video_detail_by_aweme_id",
          urlTool: "douyin_get_video_detail_by_url",
          idArgument: "aweme_id",
          urlArgument: "url",
          idDisplay: "--aweme-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.douyin
      );
    case "share-link":
      return buildDirectOperation(
        "share-link",
        buildOneOfCall(options, {
          idOption: "awemeId",
          urlOption: "url",
          idTool: "douyin_get_video_share_link_by_aweme_id",
          urlTool: "douyin_get_video_share_link_by_url",
          idArgument: "aweme_id",
          urlArgument: "url",
          idDisplay: "--aweme-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.douyin
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "awemeId",
          urlOption: "url",
          idTool: "douyin_get_video_comments_by_aweme_id",
          urlTool: "douyin_get_video_comments_by_url",
          idArgument: "aweme_id",
          urlArgument: "url",
          idDisplay: "--aweme-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.douyin
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildDouyinRepliesCall(options),
        PLATFORMS.douyin
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "secUserId",
          urlOption: "profileUrl",
          idTool: "douyin_get_user_info_by_sec_user_id",
          urlTool: "douyin_get_user_info_by_profile_url",
          idArgument: "sec_user_id",
          urlArgument: "profile_url",
          idDisplay: "--sec-user-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.douyin
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "secUserId",
          urlOption: "profileUrl",
          idTool: "douyin_get_user_posted_videos_by_sec_user_id",
          urlTool: "douyin_get_user_posted_videos_by_profile_url",
          idArgument: "sec_user_id",
          urlArgument: "profile_url",
          idDisplay: "--sec-user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.douyin
      );
    case "user-series":
      return buildDirectOperation(
        "user-series",
        buildOneOfCall(options, {
          idOption: "secUserId",
          urlOption: "profileUrl",
          idTool: "douyin_get_user_series_by_sec_user_id",
          urlTool: "douyin_get_user_series_by_profile_url",
          idArgument: "sec_user_id",
          urlArgument: "profile_url",
          idDisplay: "--sec-user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.douyin
      );
    case "transcript":
      return buildDirectOperation(
        "transcript",
        buildTranscriptCall(options, {
          urlOption: "url",
          idOption: "awemeId",
          jobOption: "jobId",
          urlTool: "douyin_submit_video_speech_text_by_video_url",
          idTool: "douyin_submit_video_speech_text_by_aweme_id",
          jobTool: "douyin_get_video_speech_text_job",
          urlArgument: "video_url",
          idArgument: "aweme_id",
          jobArgument: "job_id",
          urlDisplay: "--url",
          idDisplay: "--aweme-id",
          jobDisplay: "--job-id",
        }),
        PLATFORMS.douyin
      );
    default:
      throw new Error(
        `Unsupported Douyin command "${action}". Use ${DOUYIN_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildKuaishouOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation(
        "hot-search",
        {
          tool: "kuaishou_get_hot_search_list",
          toolArguments: {},
        },
        PLATFORMS.kuaishou
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildKuaishouSearchCall(options),
        PLATFORMS.kuaishou
      );
    case "user-search":
      return buildDirectOperation(
        "user-search",
        buildKuaishouUserSearchCall(options),
        PLATFORMS.kuaishou
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "photoId",
          urlOption: "url",
          idTool: "kuaishou_get_video_detail_by_photo_id",
          urlTool: "kuaishou_get_video_detail_by_url",
          idArgument: "photo_id",
          urlArgument: "url",
          idDisplay: "--photo-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.kuaishou
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "photoId",
          urlOption: "url",
          idTool: "kuaishou_get_video_comments_by_photo_id",
          urlTool: "kuaishou_get_video_comments_by_url",
          idArgument: "photo_id",
          urlArgument: "url",
          idDisplay: "--photo-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.kuaishou
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildKuaishouRepliesCall(options),
        PLATFORMS.kuaishou
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "kuaishou_get_user_info_by_user_id",
          urlTool: "kuaishou_get_user_info_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.kuaishou
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "kuaishou_get_user_posted_videos_by_user_id",
          urlTool: "kuaishou_get_user_posted_videos_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.kuaishou
      );
    case "transcript":
      return buildDirectOperation(
        "transcript",
        buildTranscriptCall(options, {
          urlOption: "url",
          idOption: "photoId",
          jobOption: "jobId",
          urlTool: "kuaishou_submit_video_speech_text_by_video_url",
          idTool: "kuaishou_submit_video_speech_text_by_photo_id",
          jobTool: "kuaishou_get_video_speech_text_job",
          urlArgument: "video_url",
          idArgument: "photo_id",
          jobArgument: "job_id",
          urlDisplay: "--url",
          idDisplay: "--photo-id",
          jobDisplay: "--job-id",
        }),
        PLATFORMS.kuaishou
      );
    default:
      throw new Error(
        `Unsupported Kuaishou command "${action}". Use ${KUAISHOU_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildBilibiliOperation(action, options) {
  switch (action) {
    case "search-videos":
      return buildDirectOperation(
        "search-videos",
        buildBilibiliVideoSearchCall(options),
        PLATFORMS.bilibili
      );
    case "search-articles":
      return buildDirectOperation(
        "search-articles",
        buildBilibiliArticleSearchCall(options),
        PLATFORMS.bilibili
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "contentId",
          urlOption: "url",
          idTool: "bilibili_get_content_detail_by_id",
          urlTool: "bilibili_get_content_detail_by_url",
          idArgument: "content_id",
          urlArgument: "url",
          idDisplay: "--content-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.bilibili
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "contentId",
          urlOption: "url",
          idTool: "bilibili_get_content_comments_by_id",
          urlTool: "bilibili_get_content_comments_by_url",
          idArgument: "content_id",
          urlArgument: "url",
          idDisplay: "--content-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
          extraArguments: buildBilibiliCommentsExtraArguments(options),
        }),
        PLATFORMS.bilibili
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildBilibiliRepliesCall(options),
        PLATFORMS.bilibili
      );
    case "reactions":
      return buildDirectOperation(
        "reactions",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "url",
          idTool: "bilibili_get_content_likes_and_reposts_by_post_id",
          urlTool: "bilibili_get_content_likes_and_reposts_by_url",
          idArgument: "post_id",
          urlArgument: "url",
          idDisplay: "--post-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.bilibili
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "bilibili_get_user_info_by_user_id",
          urlTool: "bilibili_get_user_info_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.bilibili
      );
    case "user-videos":
      return buildDirectOperation(
        "user-videos",
        buildBilibiliUserContentCall(options, {
          idTool: "bilibili_get_user_posted_videos_by_user_id",
          urlTool: "bilibili_get_user_posted_videos_by_profile_url",
          includeSortType: true,
        }),
        PLATFORMS.bilibili
      );
    case "user-articles":
      return buildDirectOperation(
        "user-articles",
        buildBilibiliUserContentCall(options, {
          idTool: "bilibili_get_user_posted_articles_by_user_id",
          urlTool: "bilibili_get_user_posted_articles_by_profile_url",
        }),
        PLATFORMS.bilibili
      );
    case "user-dynamics":
      return buildDirectOperation(
        "user-dynamics",
        buildBilibiliUserContentCall(options, {
          idTool: "bilibili_get_user_posted_dynamics_by_user_id",
          urlTool: "bilibili_get_user_posted_dynamics_by_profile_url",
        }),
        PLATFORMS.bilibili
      );
    case "download-media":
    case "download":
      if (!options.url) {
        throw new Error(`Missing --url for bilibili ${action}.`);
      }
      return buildDirectOperation(
        action,
        {
          tool: "bilibili_get_video_download_links",
          toolArguments: {
            url: options.url,
          },
        },
        PLATFORMS.bilibili
      );
    default:
      throw new Error(
        `Unsupported Bilibili command "${action}". Use ${BILIBILI_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildWeiboOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation(
        "hot-search",
        {
          tool: "weibo_get_hot_search_list",
          toolArguments: {},
        },
        PLATFORMS.weibo
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildWeiboSearchCall(options),
        PLATFORMS.weibo
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "postUrl",
          idTool: "weibo_get_post_detail_by_post_id",
          urlTool: "weibo_get_post_detail_by_post_url",
          idArgument: "post_id",
          urlArgument: "post_url",
          idDisplay: "--post-id",
          urlDisplay: "--post-url",
        }),
        PLATFORMS.weibo
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "postUrl",
          idTool: "weibo_get_post_comments_by_post_id",
          urlTool: "weibo_get_post_comments_by_post_url",
          idArgument: "post_id",
          urlArgument: "post_url",
          idDisplay: "--post-id",
          urlDisplay: "--post-url",
          pageToken: options.pageToken,
          extraArguments: buildWeiboCommentsExtraArguments(options),
        }),
        PLATFORMS.weibo
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildWeiboRepliesCall(options),
        PLATFORMS.weibo
      );
    case "likers":
      return buildDirectOperation(
        "likers",
        buildWeiboPostListByPostIdCall(options, "likers", "weibo_get_post_liker_list_by_post_id"),
        PLATFORMS.weibo
      );
    case "reposts":
      return buildDirectOperation(
        "reposts",
        buildWeiboPostListByPostIdCall(options, "reposts", "weibo_get_post_repost_list_by_post_id"),
        PLATFORMS.weibo
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "weibo_get_user_info_by_user_id",
          urlTool: "weibo_get_user_info_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.weibo
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "weibo_get_user_posts_by_user_id",
          urlTool: "weibo_get_user_posts_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.weibo
      );
    case "transcript":
      return buildDirectOperation(
        "transcript",
        buildTranscriptCall(options, {
          urlOption: "postUrl",
          idOption: "postId",
          jobOption: "jobId",
          urlTool: "weibo_submit_video_speech_text_by_post_url",
          idTool: "weibo_submit_video_speech_text_by_post_id",
          jobTool: "weibo_get_video_speech_text_job",
          urlArgument: "post_url",
          idArgument: "post_id",
          jobArgument: "job_id",
          urlDisplay: "--post-url",
          idDisplay: "--post-id",
          jobDisplay: "--job-id",
        }),
        PLATFORMS.weibo
      );
    default:
      throw new Error(
        `Unsupported Weibo command "${action}". Use ${WEIBO_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildToutiaoOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation(
        "hot-search",
        {
          tool: "toutiao_get_hot_search_list",
          toolArguments: {},
        },
        PLATFORMS.toutiao
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildToutiaoSearchCall(options),
        PLATFORMS.toutiao
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "url",
          idTool: "toutiao_get_post_detail_by_post_id",
          urlTool: "toutiao_get_post_detail_by_url",
          idArgument: "post_id",
          urlArgument: "url",
          idDisplay: "--post-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.toutiao
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "url",
          idTool: "toutiao_get_post_comments_by_post_id",
          urlTool: "toutiao_get_post_comments_by_url",
          idArgument: "post_id",
          urlArgument: "url",
          idDisplay: "--post-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.toutiao
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildToutiaoRepliesCall(options),
        PLATFORMS.toutiao
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "toutiao_get_user_info_by_user_id",
          urlTool: "toutiao_get_user_info_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.toutiao
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "profileUrl",
          idTool: "toutiao_get_user_posts_by_user_id",
          urlTool: "toutiao_get_user_posts_by_profile_url",
          idArgument: "user_id",
          urlArgument: "profile_url",
          idDisplay: "--user-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
          extraArguments: buildToutiaoUserPostsExtraArguments(options),
        }),
        PLATFORMS.toutiao
      );
    default:
      throw new Error(
        `Unsupported Toutiao command "${action}". Use ${TOUTIAO_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildWechatOperation(action, options) {
  switch (action) {
    case "hot-search":
      return buildDirectOperation(
        "hot-search",
        {
          tool: "wechat_get_hot_search_list",
          toolArguments: {},
        },
        PLATFORMS.wechat
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildWechatSearchCall(options),
        PLATFORMS.wechat
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildExactlyOneCall(options, { choices: [
          { option: "encryptedObjectId", argument: "encrypted_object_id", tool: "wechat_get_video_detail_by_encrypted_object_id", display: "--encrypted-object-id" },
          { option: "objectId", argument: "object_id", tool: "wechat_get_video_detail_by_object_id", display: "--object-id" },
          { option: "url", argument: "url", tool: "wechat_get_video_detail_by_url", display: "--url" },
        ] }),
        PLATFORMS.wechat
      );
    case "article":
      return buildDirectOperation(
        "article",
        buildWechatArticleCall(options),
        PLATFORMS.wechat
      );
    case "article-stats":
      return buildDirectOperation(
        "article-stats",
        buildWechatArticleStatsCall(options),
        PLATFORMS.wechat
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildWechatCommentsCall(options),
        PLATFORMS.wechat
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildWechatRepliesCall(options),
        PLATFORMS.wechat
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "url",
          idTool: "wechat_get_user_info_by_user_id",
          urlTool: "wechat_get_user_info_by_url",
          idArgument: "user_id",
          urlArgument: "url",
          idDisplay: "--user-id",
          urlDisplay: "--url",
        }),
        PLATFORMS.wechat
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "userId",
          urlOption: "url",
          idTool: "wechat_get_user_posted_videos_by_user_id",
          urlTool: "wechat_get_user_posted_videos_by_url",
          idArgument: "user_id",
          urlArgument: "url",
          idDisplay: "--user-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.wechat
      );
    case "transcript":
      return buildDirectOperation(
        "transcript",
        buildTranscriptCall(options, {
          urlOption: "url",
          idOption: "encryptedObjectId",
          jobOption: "jobId",
          urlTool: "wechat_submit_video_speech_text_by_video_url",
          idTool: "wechat_submit_video_speech_text_by_encrypted_object_id",
          jobTool: "wechat_get_video_speech_text_job",
          urlArgument: "video_url",
          idArgument: "encrypted_object_id",
          jobArgument: "job_id",
          urlDisplay: "--url",
          idDisplay: "--encrypted-object-id",
          jobDisplay: "--job-id",
        }),
        PLATFORMS.wechat
      );
    default:
      throw new Error(
        `Unsupported WeChat command "${action}". Use ${WECHAT_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildSensitiveCheckOperation(action, options) {
  switch (action) {
    case "text":
      return buildDirectOperation(
        "text",
        buildSensitiveCheckTextCall(options),
        PLATFORMS["sensitive-check"]
      );
    default:
      throw new Error(
        `Unsupported sensitive-check command "${action}". Use ${SENSITIVE_CHECK_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildZhihuOperation(action, options) {
  switch (action) {
    case "hot-list":
      return buildDirectOperation(
        "hot-list",
        {
          tool: "zhihu_get_hot_list",
          toolArguments: {},
        },
        PLATFORMS.zhihu
      );
    case "search":
      return buildDirectOperation(
        "search",
        buildZhihuSearchCall(options),
        PLATFORMS.zhihu
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildRequiredIdCall(options, {
          idOption: "contentUrl",
          tool: "zhihu_get_content_detail_by_url",
          idArgument: "content_url",
          idDisplay: "--content-url",
          platformLabel: "zhihu detail",
        }),
        PLATFORMS.zhihu
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildZhihuCommentsCall(options),
        PLATFORMS.zhihu
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildZhihuRepliesCall(options),
        PLATFORMS.zhihu
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildRequiredIdCall(options, {
          idOption: "profileUrl",
          tool: "zhihu_get_user_info_by_profile_url",
          idArgument: "profile_url",
          idDisplay: "--profile-url",
          platformLabel: "zhihu user-info",
        }),
        PLATFORMS.zhihu
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildRequiredIdCall(options, {
          idOption: "profileUrl",
          tool: "zhihu_get_user_posted_articles_by_profile_url",
          idArgument: "profile_url",
          idDisplay: "--profile-url",
          platformLabel: "zhihu user-posts",
          pageToken: options.pageToken,
        }),
        PLATFORMS.zhihu
      );
    default:
      throw new Error(
        `Unsupported Zhihu command "${action}". Use ${ZHIHU_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildInstagramOperation(action, options) {
  switch (action) {
    case "search":
      return buildDirectOperation(
        "search",
        buildKeywordSearchCall(options, {
          platformLabel: "instagram search",
          tool: "instagram_search_posts",
        }),
        PLATFORMS.instagram
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "postUrl",
          idTool: "instagram_get_post_detail_by_post_id",
          urlTool: "instagram_get_post_detail_by_post_url",
          idArgument: "post_id",
          urlArgument: "post_url",
          idDisplay: "--post-id",
          urlDisplay: "--post-url",
        }),
        PLATFORMS.instagram
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildRequiredIdCall(options, {
          idOption: "postUrl",
          tool: "instagram_get_post_comments_by_post_url",
          idArgument: "post_url",
          idDisplay: "--post-url",
          platformLabel: "instagram comments",
          pageToken: options.pageToken,
        }),
        PLATFORMS.instagram
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildPostCommentRepliesCall(options, {
          platformLabel: "instagram replies",
          tool: "instagram_get_post_comment_replies_by_comment_id",
        }),
        PLATFORMS.instagram
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "username",
          urlOption: "profileUrl",
          idTool: "instagram_get_user_info_by_username",
          urlTool: "instagram_get_user_info_by_profile_url",
          idArgument: "username",
          urlArgument: "profile_url",
          idDisplay: "--username",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.instagram
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "username",
          urlOption: "profileUrl",
          idTool: "instagram_get_user_posts_by_username",
          urlTool: "instagram_get_user_posts_by_profile_url",
          idArgument: "username",
          urlArgument: "profile_url",
          idDisplay: "--username",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.instagram
      );
    default:
      throw new Error(
        `Unsupported Instagram command "${action}". Use ${INSTAGRAM_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildXOperation(action, options) {
  switch (action) {
    case "search":
      return buildDirectOperation(
        "search",
        buildXSearchCall(options),
        PLATFORMS.x
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "postUrl",
          idTool: "x_get_post_detail_by_post_id",
          urlTool: "x_get_post_detail_by_post_url",
          idArgument: "post_id",
          urlArgument: "post_url",
          idDisplay: "--post-id",
          urlDisplay: "--post-url",
        }),
        PLATFORMS.x
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "postUrl",
          idTool: "x_get_post_comments_by_post_id",
          urlTool: "x_get_post_comments_by_post_url",
          idArgument: "post_id",
          urlArgument: "post_url",
          idDisplay: "--post-id",
          urlDisplay: "--post-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.x
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildPostCommentRepliesCall(options, {
          platformLabel: "x replies",
          tool: "x_get_post_comment_replies_by_comment_id",
        }),
        PLATFORMS.x
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildExactlyOneCall(options, {
          choices: [
            {
              option: "userId",
              tool: "x_get_user_info_by_user_id",
              argument: "user_id",
              display: "--user-id",
            },
            {
              option: "username",
              tool: "x_get_user_info_by_username",
              argument: "username",
              display: "--username",
            },
            {
              option: "profileUrl",
              tool: "x_get_user_info_by_profile_url",
              argument: "profile_url",
              display: "--profile-url",
            },
          ],
        }),
        PLATFORMS.x
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildExactlyOneCall(options, {
          pageToken: options.pageToken,
          choices: [
            {
              option: "userId",
              tool: "x_get_user_posts_by_user_id",
              argument: "user_id",
              display: "--user-id",
            },
            {
              option: "username",
              tool: "x_get_user_posts_by_username",
              argument: "username",
              display: "--username",
            },
            {
              option: "profileUrl",
              tool: "x_get_user_posts_by_profile_url",
              argument: "profile_url",
              display: "--profile-url",
            },
          ],
        }),
        PLATFORMS.x
      );
    default:
      throw new Error(
        `Unsupported X command "${action}". Use ${X_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildYoutubeOperation(action, options) {
  switch (action) {
    case "search":
      return buildDirectOperation(
        "search",
        buildYoutubeSearchCall(options),
        PLATFORMS.youtube
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildRequiredIdCall(options, {
          idOption: "url",
          tool: "youtube_get_video_detail_by_url",
          idArgument: "video_url",
          idDisplay: "--url",
          platformLabel: "youtube detail",
        }),
        PLATFORMS.youtube
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildYoutubeCommentsCall(options),
        PLATFORMS.youtube
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildRequiredIdCall(options, {
          idOption: "replyToken",
          tool: "youtube_get_video_comment_replies",
          idArgument: "reply_token",
          idDisplay: "--reply-token",
          platformLabel: "youtube replies",
          pageToken: options.pageToken,
        }),
        PLATFORMS.youtube
      );
    case "channel-info":
      return buildDirectOperation(
        "channel-info",
        buildRequiredIdCall(options, {
          idOption: "channelUrl",
          tool: "youtube_get_channel_info_by_url",
          idArgument: "channel_url",
          idDisplay: "--channel-url",
          platformLabel: "youtube channel-info",
        }),
        PLATFORMS.youtube
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildYoutubeUserPostsCall(options),
        PLATFORMS.youtube
      );
    default:
      throw new Error(
        `Unsupported YouTube command "${action}". Use ${YOUTUBE_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildTikTokOperation(action, options) {
  switch (action) {
    case "search":
      return buildDirectOperation(
        "search",
        buildTikTokSearchCall(options),
        PLATFORMS.tiktok
      );
    case "detail":
      return buildDirectOperation(
        "detail",
        buildRequiredIdCall(options, {
          idOption: "url",
          tool: "tiktok_get_post_detail_by_url",
          idArgument: "url",
          idDisplay: "--url",
          platformLabel: "tiktok detail",
        }),
        PLATFORMS.tiktok
      );
    case "comments":
      return buildDirectOperation(
        "comments",
        buildOneOfCall(options, {
          idOption: "postId",
          urlOption: "url",
          idTool: "tiktok_get_post_comments_by_post_id",
          urlTool: "tiktok_get_post_comments_by_url",
          idArgument: "post_id",
          urlArgument: "url",
          idDisplay: "--post-id",
          urlDisplay: "--url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.tiktok
      );
    case "replies":
      return buildDirectOperation(
        "replies",
        buildPostCommentRepliesCall(options, {
          platformLabel: "tiktok replies",
          tool: "tiktok_get_post_comment_replies",
        }),
        PLATFORMS.tiktok
      );
    case "user-info":
      return buildDirectOperation(
        "user-info",
        buildOneOfCall(options, {
          idOption: "tiktokId",
          urlOption: "profileUrl",
          idTool: "tiktok_get_user_info_by_tiktok_id",
          urlTool: "tiktok_get_user_info_by_profile_url",
          idArgument: "tiktok_id",
          urlArgument: "profile_url",
          idDisplay: "--tiktok-id",
          urlDisplay: "--profile-url",
        }),
        PLATFORMS.tiktok
      );
    case "user-posts":
      return buildDirectOperation(
        "user-posts",
        buildOneOfCall(options, {
          idOption: "tiktokId",
          urlOption: "profileUrl",
          idTool: "tiktok_get_user_posts_by_tiktok_id",
          urlTool: "tiktok_get_user_posts_by_profile_url",
          idArgument: "tiktok_id",
          urlArgument: "profile_url",
          idDisplay: "--tiktok-id",
          urlDisplay: "--profile-url",
          pageToken: options.pageToken,
        }),
        PLATFORMS.tiktok
      );
    default:
      throw new Error(
        `Unsupported TikTok command "${action}". Use ${TIKTOK_DIRECT_ACTION_NAMES}.`
      );
  }
}

function buildDirectOperation(operation, call, platform = PLATFORMS.xhs) {
  const { tool, toolArguments, ...metadata } = call;
  return {
    platform,
    operation,
    backend: "mcp",
    tool,
    arguments: toolArguments,
    ...metadata,
  };
}

function buildXhsSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for xhs search.");
  }
  const sinceDays = parseOptionalSinceDays(options);
  const requestedSortType =
    options.sortType === undefined && sinceDays !== undefined
      ? "time_descending"
      : options.sortType || "general";
  const sortType = parseSemanticOption(
    requestedSortType,
    "--sort-type",
    XHS_SEARCH_SORT_TYPES,
    XHS_LEGACY_SEARCH_SORT_TYPE_ALIASES,
    XHS_SEARCH_SORT_TYPES.join(", ")
  );
  const noteType = options.noteType || "all";
  const allowedNoteTypes = ["all", "image", "video"];
  if (!allowedNoteTypes.includes(noteType)) {
    throw new Error(
      `Unsupported --note-type "${noteType}". Use one of: ${allowedNoteTypes.join(", ")}.`
    );
  }
  const publishTimeRange = options.publishTimeRange || "all";
  const allowedPublishTimeRanges = ["all", "day", "week", "half_year"];
  if (!allowedPublishTimeRanges.includes(publishTimeRange)) {
    throw new Error(
      `Unsupported --publish-time-range "${publishTimeRange}". Use one of: ${allowedPublishTimeRanges.join(", ")}.`
    );
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  if (options.sortType !== undefined) {
    toolArguments.sort_type = sortType;
  } else if (sinceDays !== undefined) {
    toolArguments.sort_type = "time_descending";
  }
  if (options.noteType !== undefined) {
    toolArguments.note_type = noteType;
  }
  if (options.publishTimeRange !== undefined) {
    toolArguments.publish_time_range = publishTimeRange;
  } else if (sinceDays !== undefined) {
    const nativeRange = nativePublishTimeRangeForSinceDays(sinceDays);
    if (nativeRange) {
      toolArguments.publish_time_range = nativeRange;
    }
  }
  return {
    tool: "xhs_search_notes",
    toolArguments,
  };
}

function buildOneOfCall(
  options,
  {
    idOption,
    urlOption,
    idTool,
    urlTool,
    idArgument,
    urlArgument,
    idDisplay,
    urlDisplay,
    pageToken,
    extraArguments = {},
  }
) {
  const idValue = options[idOption];
  const urlValue = options[urlOption];
  if (idValue && urlValue) {
    throw new Error(`Use only one of ${idDisplay} or ${urlDisplay}.`);
  }
  if (!idValue && !urlValue) {
    throw new Error(`Missing input. Use ${idDisplay} or ${urlDisplay}.`);
  }
  const toolArguments = {};
  const tool = idValue ? idTool : urlTool;
  toolArguments[idValue ? idArgument : urlArgument] = idValue || urlValue;
  if (pageToken) {
    toolArguments.page_token = pageToken;
  }
  Object.assign(toolArguments, extraArguments);
  return { tool, toolArguments };
}

function buildXhsCommentsExtraArguments(options) {
  const toolArguments = {};
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      XHS_COMMENT_SORT_TYPES,
      XHS_COMMENT_SORT_TYPES.join(", ")
    );
  }
  return toolArguments;
}

function buildWeiboCommentsExtraArguments(options) {
  const toolArguments = {};
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      WEIBO_COMMENT_SORT_TYPES,
      WEIBO_COMMENT_SORT_TYPES.join(", ")
    );
  }
  return toolArguments;
}

function buildTranscriptCall(
  options,
  {
    urlOption,
    idOption,
    jobOption,
    urlTool,
    idTool,
    jobTool,
    urlArgument,
    idArgument,
    jobArgument,
    urlDisplay,
    idDisplay,
    jobDisplay,
  }
) {
  const choices = [
    {
      value: options[urlOption],
      tool: urlTool,
      argument: urlArgument,
    },
    {
      value: options[idOption],
      tool: idTool,
      argument: idArgument,
    },
    {
      value: options[jobOption],
      tool: jobTool,
      argument: jobArgument,
    },
  ].filter((choice) => Boolean(choice.value));
  const displays = `${urlDisplay}, ${idDisplay}, or ${jobDisplay}`;

  if (choices.length === 0) {
    throw new Error(`Missing input. Use exactly one of ${displays}.`);
  }
  if (choices.length > 1) {
    throw new Error(`Use exactly one of ${displays}.`);
  }

  const choice = choices[0];
  return {
    tool: choice.tool,
    toolArguments: {
      [choice.argument]: choice.value,
    },
    transcriptJobTool: jobTool,
    transcriptJobArgument: jobArgument,
    transcriptIsJobLookup: choice.tool === jobTool,
  };
}

function buildRequiredIdCall(
  options,
  {
    idOption,
    tool,
    idArgument,
    idDisplay,
    platformLabel,
    pageToken,
  }
) {
  const idValue = options[idOption];
  if (!idValue) {
    throw new Error(`Missing ${idDisplay} for ${platformLabel}.`);
  }
  const toolArguments = {
    [idArgument]: idValue,
  };
  if (pageToken) {
    toolArguments.page_token = pageToken;
  }
  return { tool, toolArguments };
}

function buildExactlyOneCall(options, { choices, pageToken }) {
  const selectedChoices = choices.filter((choice) => Boolean(options[choice.option]));
  const displays = choices.map((choice) => choice.display).join(", ");
  if (selectedChoices.length === 0) {
    throw new Error(`Missing input. Use exactly one of ${displays}.`);
  }
  if (selectedChoices.length > 1) {
    throw new Error(`Use exactly one of ${displays}.`);
  }
  const choice = selectedChoices[0];
  const toolArguments = {
    [choice.argument]: options[choice.option],
  };
  if (pageToken) {
    toolArguments.page_token = pageToken;
  }
  return {
    tool: choice.tool,
    toolArguments,
  };
}

function buildKeywordSearchCall(options, { platformLabel, tool }) {
  if (!options.keyword) {
    throw new Error(`Missing --keyword for ${platformLabel}.`);
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool,
    toolArguments,
  };
}

function buildBilibiliVideoSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for bilibili search-videos.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      BILIBILI_VIDEO_SEARCH_SORT_TYPES,
      BILIBILI_VIDEO_SEARCH_SORT_TYPES.join(", ")
    );
  }
  if (options.publishTimeRange !== undefined) {
    toolArguments.publish_time_range = parseAllowedStringOption(
      options.publishTimeRange,
      "--publish-time-range",
      BILIBILI_PUBLISH_TIME_RANGES,
      BILIBILI_PUBLISH_TIME_RANGES.join(", ")
    );
  }
  if (options.publishTimeStartDate !== undefined) {
    toolArguments.publish_time_start_date = options.publishTimeStartDate;
  }
  if (options.publishTimeEndDate !== undefined) {
    toolArguments.publish_time_end_date = options.publishTimeEndDate;
  }
  if (options.durationRange !== undefined) {
    toolArguments.duration_range = parseAllowedStringOption(
      options.durationRange,
      "--duration-range",
      BILIBILI_DURATION_RANGES,
      BILIBILI_DURATION_RANGES.join(", ")
    );
  }
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "bilibili_search_videos",
    toolArguments,
  };
}

function buildBilibiliArticleSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for bilibili search-articles.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      BILIBILI_ARTICLE_SEARCH_SORT_TYPES,
      BILIBILI_ARTICLE_SEARCH_SORT_TYPES.join(", ")
    );
  }
  if (options.category !== undefined) {
    toolArguments.category = parseAllowedStringOption(
      options.category,
      "--category",
      BILIBILI_ARTICLE_CATEGORIES,
      BILIBILI_ARTICLE_CATEGORIES.join(", ")
    );
  }
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "bilibili_search_articles",
    toolArguments,
  };
}

function buildBilibiliCommentsExtraArguments(options) {
  const toolArguments = {};
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      BILIBILI_COMMENT_SORT_TYPES,
      BILIBILI_COMMENT_SORT_TYPES.join(", ")
    );
  }
  return toolArguments;
}

function buildBilibiliRepliesCall(options) {
  if (!options.commentObjectId) {
    throw new Error("Missing --comment-object-id for bilibili replies.");
  }
  if (!options.commentObjectType) {
    throw new Error("Missing --comment-object-type for bilibili replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for bilibili replies.");
  }
  const toolArguments = {
    comment_object_id: options.commentObjectId,
    comment_object_type: parsePositiveIntegerOption(
      options.commentObjectType,
      "--comment-object-type"
    ),
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "bilibili_get_content_comment_replies_by_comment_id",
    toolArguments,
  };
}

function buildBilibiliUserContentCall(
  options,
  { idTool, urlTool, includeSortType = false }
) {
  const call = buildOneOfCall(options, {
    idOption: "userId",
    urlOption: "profileUrl",
    idTool,
    urlTool,
    idArgument: "user_id",
    urlArgument: "profile_url",
    idDisplay: "--user-id",
    urlDisplay: "--profile-url",
    pageToken: options.pageToken,
  });
  if (includeSortType && options.sortType !== undefined) {
    call.toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      BILIBILI_USER_VIDEO_SORT_TYPES,
      BILIBILI_USER_VIDEO_SORT_TYPES.join(", ")
    );
  }
  return call;
}

function buildZhihuSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for zhihu search.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.contentType !== undefined) {
    toolArguments.content_type = parseAllowedStringOption(
      options.contentType,
      "--content-type",
      ZHIHU_CONTENT_TYPES,
      ZHIHU_CONTENT_TYPES.join(", ")
    );
  }
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      ZHIHU_SEARCH_SORT_TYPES,
      ZHIHU_SEARCH_SORT_TYPES.join(", ")
    );
  }
  if (options.publishTimeRange !== undefined) {
    toolArguments.publish_time_range = parseAllowedStringOption(
      options.publishTimeRange,
      "--publish-time-range",
      ZHIHU_PUBLISH_TIME_RANGES,
      ZHIHU_PUBLISH_TIME_RANGES.join(", ")
    );
  }
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "zhihu_search_content",
    toolArguments,
  };
}

function buildZhihuCommentsCall(options) {
  const call = buildRequiredIdCall(options, {
    idOption: "contentUrl",
    tool: "zhihu_get_content_comments_by_url",
    idArgument: "content_url",
    idDisplay: "--content-url",
    platformLabel: "zhihu comments",
    pageToken: options.pageToken,
  });
  if (options.sortType !== undefined) {
    call.toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      ZHIHU_COMMENT_SORT_TYPES,
      ZHIHU_COMMENT_SORT_TYPES.join(", ")
    );
  }
  return call;
}

function buildZhihuRepliesCall(options) {
  if (!options.contentUrl) {
    throw new Error("Missing --content-url for zhihu replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for zhihu replies.");
  }
  const toolArguments = {
    content_url: options.contentUrl,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "zhihu_get_comment_replies_by_url",
    toolArguments,
  };
}

function buildPostCommentRepliesCall(options, { platformLabel, tool }) {
  if (!options.postId) {
    throw new Error(`Missing --post-id for ${platformLabel}.`);
  }
  if (!options.commentId) {
    throw new Error(`Missing --comment-id for ${platformLabel}.`);
  }
  const toolArguments = {
    post_id: options.postId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool,
    toolArguments,
  };
}

function buildXSearchCall(options) {
  const call = buildKeywordSearchCall(options, {
    platformLabel: "x search",
    tool: "x_search_posts",
  });
  if (options.sortType !== undefined) {
    call.toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      X_SEARCH_SORT_TYPES,
      X_SEARCH_SORT_TYPES.join(", ")
    );
  }
  return call;
}

function buildYoutubeSearchCall(options) {
  const call = buildKeywordSearchCall(options, {
    platformLabel: "youtube search",
    tool: "youtube_search_videos",
  });
  if (options.sortType !== undefined) {
    call.toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      YOUTUBE_SEARCH_SORT_TYPES,
      YOUTUBE_SEARCH_SORT_TYPES.join(", ")
    );
  }
  if (options.videoType !== undefined) {
    call.toolArguments.video_type = parseAllowedStringOption(
      options.videoType,
      "--video-type",
      YOUTUBE_SEARCH_VIDEO_TYPES,
      YOUTUBE_SEARCH_VIDEO_TYPES.join(", ")
    );
  }
  if (options.publishTimeRange !== undefined) {
    call.toolArguments.publish_time_range = parseAllowedStringOption(
      options.publishTimeRange,
      "--publish-time-range",
      YOUTUBE_SEARCH_PUBLISH_TIME_RANGES,
      YOUTUBE_SEARCH_PUBLISH_TIME_RANGES.join(", ")
    );
  }
  if (options.durationRange !== undefined) {
    call.toolArguments.duration_range = parseAllowedStringOption(
      options.durationRange,
      "--duration-range",
      YOUTUBE_SEARCH_DURATION_RANGES,
      YOUTUBE_SEARCH_DURATION_RANGES.join(", ")
    );
  }
  return call;
}

function buildYoutubeCommentsCall(options) {
  const call = buildRequiredIdCall(options, {
    idOption: "url",
    tool: "youtube_get_video_comments_by_url",
    idArgument: "video_url",
    idDisplay: "--url",
    platformLabel: "youtube comments",
    pageToken: options.pageToken,
  });
  if (options.sortType !== undefined) {
    call.toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      YOUTUBE_COMMENT_SORT_TYPES,
      YOUTUBE_COMMENT_SORT_TYPES.join(", ")
    );
  }
  return call;
}

function buildYoutubeUserPostsCall(options) {
  const call = buildRequiredIdCall(options, {
    idOption: "channelUrl",
    tool: "youtube_get_user_posted_videos_by_channel_url",
    idArgument: "channel_url",
    idDisplay: "--channel-url",
    platformLabel: "youtube user-posts",
    pageToken: options.pageToken,
  });
  if (options.videoType !== undefined) {
    call.toolArguments.video_type = parseAllowedStringOption(
      options.videoType,
      "--video-type",
      YOUTUBE_CHANNEL_VIDEO_TYPES,
      YOUTUBE_CHANNEL_VIDEO_TYPES.join(", ")
    );
  }
  return call;
}

function buildTikTokSearchCall(options) {
  const call = buildKeywordSearchCall(options, {
    platformLabel: "tiktok search",
    tool: "tiktok_search_posts",
  });
  if (options.contentType !== undefined) {
    call.toolArguments.content_type = parseAllowedStringOption(
      options.contentType,
      "--content-type",
      TIKTOK_CONTENT_TYPES,
      TIKTOK_CONTENT_TYPES.join(", ")
    );
  }
  return call;
}

function buildDouyinSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for douyin search.");
  }
  const sinceDays = parseOptionalSinceDays(options);
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      DOUYIN_SEARCH_SORT_TYPES,
      DOUYIN_SEARCH_SORT_TYPES.join(", ")
    );
  } else if (sinceDays !== undefined) {
    toolArguments.sort_type = "time_descending";
  }
  if (options.publishTimeRange !== undefined) {
    toolArguments.publish_time_range = parseAllowedStringOption(
      options.publishTimeRange,
      "--publish-time-range",
      DOUYIN_SEARCH_PUBLISH_TIME_RANGES,
      DOUYIN_SEARCH_PUBLISH_TIME_RANGES.join(", ")
    );
  } else if (sinceDays !== undefined) {
    const nativeRange = nativePublishTimeRangeForSinceDays(sinceDays);
    if (nativeRange) {
      toolArguments.publish_time_range = nativeRange;
    }
  }
  if (options.durationRange !== undefined) {
    toolArguments.duration_range = parseAllowedStringOption(
      options.durationRange,
      "--duration-range",
      DOUYIN_SEARCH_DURATION_RANGES,
      DOUYIN_SEARCH_DURATION_RANGES.join(", ")
    );
  }
  if (options.contentType !== undefined) {
    toolArguments.content_type = parseAllowedStringOption(
      options.contentType,
      "--content-type",
      DOUYIN_SEARCH_CONTENT_TYPES,
      DOUYIN_SEARCH_CONTENT_TYPES.join(", ")
    );
  }
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "douyin_search_videos",
    toolArguments,
  };
}

function buildKuaishouSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for kuaishou search.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "kuaishou_search_videos",
    toolArguments,
  };
}

function buildKuaishouUserSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for kuaishou user-search.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "kuaishou_search_users",
    toolArguments,
  };
}

function buildWeiboSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for weibo search.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "weibo_search_posts",
    toolArguments,
  };
}

function buildToutiaoSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for toutiao search.");
  }
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "toutiao_search_posts",
    toolArguments,
  };
}

function buildToutiaoUserPostsExtraArguments(options) {
  if (options.contentType === undefined) {
    return {};
  }
  return {
    content_type: parseAllowedStringOption(
      options.contentType,
      "--content-type",
      TOUTIAO_USER_POST_CONTENT_TYPES,
      TOUTIAO_USER_POST_CONTENT_TYPES.join(", ")
    ),
  };
}

function buildWechatSearchCall(options) {
  if (!options.keyword) {
    throw new Error("Missing --keyword for wechat search.");
  }
  const sinceDays = parseOptionalSinceDays(options);
  const toolArguments = {
    keyword: options.keyword,
  };
  if (options.sortType !== undefined) {
    toolArguments.sort_type = parseAllowedStringOption(
      options.sortType,
      "--sort-type",
      WECHAT_SEARCH_SORT_TYPES,
      WECHAT_SEARCH_SORT_TYPES.join(", ")
    );
  } else if (sinceDays !== undefined) {
    toolArguments.sort_type = "time_descending";
  }
  if (options.durationRange !== undefined) {
    toolArguments.duration_range = parseAllowedStringOption(
      options.durationRange,
      "--duration-range",
      WECHAT_SEARCH_DURATION_RANGES,
      WECHAT_SEARCH_DURATION_RANGES.join(", ")
    );
  }
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "wechat_search_videos",
    toolArguments,
  };
}

function buildSensitiveCheckTextCall(options) {
  if (!options.text) {
    throw new Error("Missing --text for sensitive-check text.");
  }
  const platform = parseAllowedStringOption(
    options.platform || "generic",
    "--platform",
    SENSITIVE_CHECK_PLATFORMS,
    SENSITIVE_CHECK_PLATFORMS.join(", ")
  );
  return {
    tool: "check_sensitive_text",
    toolArguments: {
      text: options.text,
      platform,
    },
  };
}

function buildDouyinRepliesCall(options) {
  if (!options.awemeId) {
    throw new Error("Missing --aweme-id for douyin replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for douyin replies.");
  }
  const toolArguments = {
    aweme_id: options.awemeId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "douyin_get_video_comment_replies_by_comment_id",
    toolArguments,
  };
}

function buildKuaishouRepliesCall(options) {
  if (!options.photoId) {
    throw new Error("Missing --photo-id for kuaishou replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for kuaishou replies.");
  }
  const toolArguments = {
    photo_id: options.photoId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "kuaishou_get_video_comment_replies_by_comment_id",
    toolArguments,
  };
}

function buildWeiboRepliesCall(options) {
  if (!options.postId) {
    throw new Error("Missing --post-id for weibo replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for weibo replies.");
  }
  const toolArguments = {
    post_id: options.postId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "weibo_get_post_comment_replies_by_comment_id",
    toolArguments,
  };
}

function buildToutiaoRepliesCall(options) {
  if (!options.commentId) {
    throw new Error("Missing --comment-id for toutiao replies.");
  }
  const toolArguments = {
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "toutiao_get_post_comment_replies_by_comment_id",
    toolArguments,
  };
}

function buildWeiboPostListByPostIdCall(options, action, tool) {
  if (!options.postId) {
    throw new Error(`Missing --post-id for weibo ${action}.`);
  }
  const toolArguments = {
    post_id: options.postId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool,
    toolArguments,
  };
}

function buildWechatCommentsCall(options) {
  const hasObjectInput = Boolean(options.objectId || options.objectNonceId);
  const hasUrlInput = Boolean(options.url);
  if (hasObjectInput && hasUrlInput) {
    throw new Error("Use only one of --object-id/--object-nonce-id or --url.");
  }
  if (hasUrlInput) {
    const toolArguments = {
      url: options.url,
    };
    if (options.pageToken) {
      toolArguments.page_token = options.pageToken;
    }
    return {
      tool: "wechat_get_video_comments_by_url",
      toolArguments,
    };
  }
  if (!options.objectId) {
    throw new Error("Missing --object-id for wechat comments.");
  }
  if (!options.objectNonceId) {
    throw new Error("Missing --object-nonce-id for wechat comments.");
  }
  const toolArguments = {
    object_id: options.objectId,
    object_nonce_id: options.objectNonceId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "wechat_get_video_comments_by_object_id",
    toolArguments,
  };
}

function buildWechatArticleCall(options) {
  if (!options.url) {
    throw new Error("Missing --url for wechat article.");
  }
  return {
    tool: "wechat_get_mp_article_detail_by_url",
    toolArguments: {
      url: options.url,
    },
  };
}

function buildWechatArticleStatsCall(options) {
  if (!options.url) {
    throw new Error("Missing --url for wechat article-stats.");
  }
  return {
    tool: "wechat_get_mp_article_stats_by_url",
    toolArguments: {
      url: options.url,
    },
  };
}

function buildWechatRepliesCall(options) {
  if (!options.objectId) {
    throw new Error("Missing --object-id for wechat replies.");
  }
  if (!options.objectNonceId) {
    throw new Error("Missing --object-nonce-id for wechat replies.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for wechat replies.");
  }
  const toolArguments = {
    object_id: options.objectId,
    object_nonce_id: options.objectNonceId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "wechat_get_video_comment_replies_by_comment_id",
    toolArguments,
  };
}


function buildXhsSubCommentsCall(options) {
  if (!options.noteId) {
    throw new Error("Missing --note-id for xhs sub-comments.");
  }
  if (!options.commentId) {
    throw new Error("Missing --comment-id for xhs sub-comments.");
  }
  const toolArguments = {
    note_id: options.noteId,
    comment_id: options.commentId,
  };
  if (options.pageToken) {
    toolArguments.page_token = options.pageToken;
  }
  return {
    tool: "xhs_get_note_sub_comments_by_comment_id",
    toolArguments,
  };
}

async function callDirectOperation(operation, requestOptions) {
  switch (operation.backend) {
    case "mcp":
      return callMcpBackend(operation, requestOptions);
    default:
      throw new Error(`Unsupported direct CLI backend: ${operation.backend}.`);
  }
}

async function callDirectOperationWithOptions(operation, options) {
  if (shouldUsePaginatedDirectOutput(options)) {
    return callPaginatedDirectOperation(operation, options);
  }
  if (operation.operation === "transcript") {
    const outputPath = options.srtOutput === undefined
      ? undefined : resolve(expandHome(options.srtOutput));
    if (outputPath) await validateSrtOutputPath(outputPath);
    const data = await callTranscriptDirectOperation(operation, options);
    if (outputPath) {
      if (data?.status === "succeeded") {
        try {
          await saveTranscriptSrt(data, outputPath);
          console.error(`${LOG_PREFIX} SRT saved: ${outputPath}`);
        } catch (error) {
          error.partialOutput = { platform: operation.platform.id,
            tool: operation.tool, arguments: operation.arguments, data };
          error.srtExportFailed = true;
          const recovery = error.code === "ERR_SRT_TIMING"
            ? "Do not query this completed job again."
            : "Retry with the existing --job-id, not a new video submission.";
          error.message = `SRT export failed: ${error.message} ${recovery}`;
          throw error;
        }
      } else {
        const continuation = !isTerminalTranscriptData(data)
          ? ` Continue with transcript --job-id "${readTranscriptJobId(data, operation) || "<job_id>"}" --srt-output <file>.`
          : "";
        console.error(`${LOG_PREFIX} SRT not exported: transcript status ${data?.status || "unknown"}.${continuation}`);
      }
    }
    return data;
  }
  return callDirectOperation(operation);
}

async function callTranscriptDirectOperation(operation, options) {
  const maxWaitSeconds = parseTranscriptMaxWaitSeconds(options);
  let currentOperation = transcriptInitialOperation(operation);
  let data = await callDirectOperation(currentOperation);
  if (maxWaitSeconds <= 0 || isTerminalTranscriptData(data)) {
    return data;
  }

  let jobId = readTranscriptJobId(data, operation);
  if (!jobId || !operation.transcriptJobTool) {
    return data;
  }

  const startedAtMs = Date.now();
  while (!isTerminalTranscriptData(data)) {
    const remainingBeforeSleep = transcriptRemainingWaitSeconds(
      startedAtMs,
      maxWaitSeconds
    );
    if (remainingBeforeSleep <= 0) {
      break;
    }

    const sleepSeconds = Math.min(
      transcriptNextPollAfterSeconds(data),
      remainingBeforeSleep
    );
    if (sleepSeconds > 0) {
      await sleepForSeconds(sleepSeconds);
    }

    const remainingSeconds = transcriptRemainingWaitSeconds(
      startedAtMs,
      maxWaitSeconds
    );
    if (remainingSeconds <= 0) {
      break;
    }

    currentOperation = transcriptGetJobOperation(operation, jobId);
    try {
      data = await callDirectOperation(currentOperation, {
        requestDeadlineMs: Date.now() + remainingSeconds * 1000,
        preserveRequestTimeout: true,
      });
    } catch (error) {
      if (isMcpRequestTimeoutError(error)) {
        break;
      }
      error.partialOutput = {
        platform: operation.platform.id,
        tool: currentOperation.tool,
        arguments: currentOperation.arguments,
        partial: true,
        error: error.structuredContent ?? { message: error.message },
        data: { ...data, job_id: jobId },
      };
      error.message = `${error.message} Resolve the error, then resume this job with ${operation.platform.id} transcript --job-id using the saved job_id and the same options; do not resubmit the video.`;
      throw error;
    }
    jobId = readTranscriptJobId(data, operation) || jobId;
  }

  return data;
}

function parseTranscriptMaxWaitSeconds(options) {
  if (options.maxWaitSeconds !== undefined) {
    return parsePositiveIntegerOption(
      options.maxWaitSeconds,
      "--max-wait-seconds"
    );
  }
  return TRANSCRIPT_DEFAULT_MAX_WAIT_SECONDS;
}

function transcriptInitialOperation(operation) {
  return cloneDirectOperation(operation);
}

function transcriptGetJobOperation(operation, jobId) {
  const jobArgument = operation.transcriptJobArgument || "job_id";
  return {
    ...operation,
    tool: operation.transcriptJobTool,
    arguments: {
      [jobArgument]: jobId,
    },
  };
}

function transcriptRemainingWaitSeconds(startedAtMs, maxWaitSeconds) {
  return maxWaitSeconds - (Date.now() - startedAtMs) / 1000;
}

function transcriptNextPollAfterSeconds(data) {
  const value = Number(data?.next_poll_after_seconds);
  if (Number.isFinite(value) && value >= 0) {
    return value;
  }
  return TRANSCRIPT_FALLBACK_POLL_SECONDS;
}

function readTranscriptJobId(data, operation) {
  const candidate =
    data?.job_id ||
    data?.next_action?.job_id ||
    data?.next_action?.arguments?.job_id ||
    operation.arguments?.[operation.transcriptJobArgument || "job_id"];
  const normalized = String(candidate || "").trim();
  return normalized || undefined;
}

function isTerminalTranscriptData(data) {
  if (data?.is_terminal === true) {
    return true;
  }
  return ["succeeded", "failed", "expired"].includes(data?.status);
}

function sleepForSeconds(seconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(seconds, 0) * 1000);
  });
}

function shouldUsePaginatedDirectOutput(options) {
  return Boolean(
    options.all ||
      options.pages !== undefined ||
      options.maxItems !== undefined ||
      options.includeReplies ||
      options.sinceDays !== undefined
  );
}

async function callPaginatedDirectOperation(operation, options) {
  const pagination = parseDirectPaginationOptions(options);
  return collectPaginatedDirectData(operation, pagination, {
    includeReplies: Boolean(options.includeReplies),
  });
}

function parseDirectPaginationOptions(options) {
  return {
    all: Boolean(options.all),
    pages:
      options.pages === undefined
        ? undefined
        : parsePositiveIntegerOption(options.pages, "--pages"),
    maxItems:
      options.maxItems === undefined
        ? undefined
        : parsePositiveIntegerOption(options.maxItems, "--max-items"),
    sinceDays: parseOptionalSinceDays(options),
  };
}

async function collectPaginatedDirectData(
  operation,
  pagination,
  { includeReplies = false } = {}
) {
  const pageLimit =
    pagination.all || shouldAutoPaginateSinceDays(operation, pagination)
      ? Number.POSITIVE_INFINITY
      : pagination.pages || 1;
  const sinceDaysCutoff =
    pagination.sinceDays === undefined
      ? undefined
      : cutoffPublishTimeForSinceDays(pagination.sinceDays);
  const collectedItems = [];
  const itemDedupeState = createPaginatedItemDedupeState();
  const seenNextMarkers = initialPaginationMarkers(operation);
  let pageCount = 0;
  let lastPageData;
  let nextMarker;
  let parentContextData = {};
  let currentOperation = cloneDirectOperation(operation);
  let stoppedBySinceDays = false;

  function preservePartialOutput(error, nextMarker) {
    error.partialOutput = {
      platform: operation.platform.id,
      tool: operation.tool,
      arguments: operation.arguments,
      partial: true,
      error: error.structuredContent ?? { message: error.message },
      data: buildPaginatedData({
        operation,
        lastPageData,
        parentContextData,
        items: collectedItems,
        pageCount,
        nextMarker,
        stoppedBySinceDays,
      }),
    };
  }

  while (pageCount < pageLimit) {
    let pageData;
    try {
      pageData = await callDirectOperation(currentOperation);
    } catch (error) {
      if (pageCount > 0) {
        const code = error.structuredContent?.code;
        const facebookPaginationEnded = operation.platform.id === "facebook" &&
          (code === "upstream_pagination_stalled" || code === "pagination_account_unavailable");
        preservePartialOutput(
          error,
          facebookPaginationEnded ? undefined : currentPageMarker(currentOperation)
        );
      }
      throw error;
    }
    pageCount += 1;
    lastPageData = pageData;
    parentContextData = mergeParentContextData(parentContextData, pageData);
    if (
      operation.tool === "douban_search_general" &&
      !parentContextData.recommended_items &&
      Array.isArray(pageData.recommended_items) &&
      pageData.recommended_items.length > 0
    ) {
      // Douban paginates the main results independently of recommendations.
      parentContextData.recommended_items = pageData.recommended_items;
    }

    const pageItems = uniquePaginatedPageItems(
      operation,
      directPageItems(pageData),
      itemDedupeState
    );
    const filteredPage = filterItemsBySinceDays(pageItems, sinceDaysCutoff);
    if (shouldStopAtSinceDaysBoundary(operation, sinceDaysCutoff, pageItems)) {
      stoppedBySinceDays = true;
    }
    const candidateItems = itemsForRemainingLimit(
      filteredPage.items,
      collectedItems.length,
      pagination.maxItems
    );
    let decoratedItems;
    try {
      decoratedItems = includeReplies && operation.operation === "comments"
        ? await attachRepliesToCommentItems(currentOperation, candidateItems, parentContextData)
        : candidateItems;
    } catch (error) {
      if (error.partialCommentItems) {
        appendItemsWithLimit(collectedItems, error.partialCommentItems, pagination.maxItems);
        delete error.partialCommentItems;
        const parentNextMarker = readNextPageMarker(currentOperation, pageData);
        preservePartialOutput(
          error,
          seenNextMarkers.has(parentNextMarker) ? undefined : parentNextMarker
        );
      }
      throw error;
    }
    appendItemsWithLimit(collectedItems, decoratedItems, pagination.maxItems);

    nextMarker = readNextPageMarker(currentOperation, pageData);
    const markerKey = nextMarker === undefined ? undefined : String(nextMarker);
    const markerRepeated =
      markerKey !== undefined && seenNextMarkers.has(markerKey);
    if (
      !nextMarker ||
      reachedMaxItems(collectedItems, pagination.maxItems) ||
      stoppedBySinceDays ||
      pageCount >= pageLimit
    ) {
      if (markerRepeated) {
        nextMarker = undefined;
      }
      break;
    }
    if (markerRepeated) {
      const error = new Error(
        `Pagination stopped because ${nextMarkerName()} repeated.`
      );
      preservePartialOutput(error, undefined);
      throw error;
    }
    seenNextMarkers.add(markerKey);
    currentOperation = operationWithNextPageMarker(currentOperation, nextMarker);
  }

  return buildPaginatedData({
    operation,
    lastPageData,
    parentContextData,
    items: collectedItems,
    pageCount,
    nextMarker,
    stoppedBySinceDays,
  });
}

function cloneDirectOperation(operation) {
  return {
    ...operation,
    arguments: { ...operation.arguments },
  };
}

function directPageItems(pageData) {
  return Array.isArray(pageData?.items) ? pageData.items : [];
}

function shouldAutoPaginateSinceDays(operation, pagination) {
  return (
    operation.operation === "user-posts" &&
    pagination.sinceDays !== undefined &&
    pagination.pages === undefined
  );
}

function cutoffPublishTimeForSinceDays(sinceDays) {
  return Math.floor(Date.now() / 1000) - sinceDays * 86400;
}

function itemPublishTimeSeconds(item) {
  const value = item?.publish_time;
  const timestamp =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : NaN;
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return undefined;
  }
  return timestamp;
}

function filterItemsBySinceDays(items, cutoffPublishTime) {
  if (cutoffPublishTime === undefined) {
    return { items };
  }
  return {
    items: items.filter((item) => {
      const publishTime = itemPublishTimeSeconds(item);
      return publishTime !== undefined && publishTime >= cutoffPublishTime;
    }),
  };
}

function shouldStopAtSinceDaysBoundary(operation, cutoffPublishTime, items) {
  if (operation.operation !== "user-posts" || cutoffPublishTime === undefined) {
    return false;
  }
  return items.some((item) => {
    if (item?.is_pinned === true) {
      return false;
    }
    const publishTime = itemPublishTimeSeconds(item);
    return publishTime !== undefined && publishTime < cutoffPublishTime;
  });
}

function createPaginatedItemDedupeState() {
  return { seenKeys: new Set() };
}

function uniquePaginatedPageItems(operation, items, itemDedupeState) {
  const uniqueItems = [];
  for (const item of items) {
    const dedupeKeys = paginatedItemDedupeKeys(operation, item);
    if (dedupeKeys.length === 0) {
      uniqueItems.push(item);
      continue;
    }
    if (dedupeKeys.some((key) => itemDedupeState.seenKeys.has(key))) {
      recordPaginatedItemDedupeKeys(itemDedupeState, dedupeKeys);
      continue;
    }
    recordPaginatedItemDedupeKeys(itemDedupeState, dedupeKeys);
    uniqueItems.push(item);
  }
  return uniqueItems;
}

function recordPaginatedItemDedupeKeys(itemDedupeState, dedupeKeys) {
  for (const key of dedupeKeys) {
    itemDedupeState.seenKeys.add(key);
  }
}

function paginatedItemDedupeKeys(operation, item) {
  if (operation.operation === "product-reviews") {
    const reviewId = itemStringField(item, "review_id");
    return reviewId ? [`review:${reviewId}`] : [];
  }
  if (operation.platform.id === "wechat" &&
      ["image-post-search", "mp-account-image-posts"].includes(operation.operation)) {
    const articleUrl = itemStringField(item, "article_url");
    return articleUrl ? [`${operation.operation}:wechat:article_url:${articleUrl}`] : [];
  }
  if (operation.operation === "user-search") {
    const userId = itemStringField(item, "user_id");
    return userId ? [`${operation.operation}:${operation.platform.id}:user_id:${userId}`] : [];
  }
  if (shouldDeduplicateCommentItems(operation)) {
    const commentId = itemStringField(item, "comment_id");
    return commentId ? [`comment:${commentId}`] : [];
  }
  if (!shouldDeduplicateContentItems(operation)) {
    return [];
  }
  const keys = [];
  const itemId = contentItemId(operation, item);
  if (itemId) {
    keys.push(`${operation.operation}:${operation.platform.id}:id:${itemId}`);
  }
  const xhsFingerprint = xhsContentItemFingerprint(operation, item);
  if (xhsFingerprint) {
    keys.push(`${operation.operation}:xhs:fingerprint:${xhsFingerprint}`);
  }
  return keys;
}

function shouldDeduplicateCommentItems(operation) {
  return ["comments", "replies", "sub-comments", "video-comments", "video-replies"].includes(operation.operation);
}

function shouldDeduplicateContentItems(operation) {
  return ["search", "user-posts", "user-replies", "user-series"].includes(operation.operation);
}

function contentItemId(operation, item) {
  switch (operation.platform.id) {
    case "hongguo": {
      const field = item?.type === "series" ? "series_id"
        : item?.type === "image_text" ? "post_id" : undefined;
      const id = field && itemStringField(item, field);
      return id ? `${field}:${id}` : undefined;
    }
    case "tieba":
      return itemStringField(item, "thread_id");
    case "xhs":
      return itemStringField(item, "note_id");
    case "douyin":
      if (operation.operation === "user-series") {
        return itemStringField(item, "series_id");
      }
      return itemStringField(item, "aweme_id");
    case "kuaishou":
      return itemStringField(item, "photo_id");
    case "bilibili":
      return (
        itemStringField(item, "content_id") ||
        itemStringField(item, "bvid") ||
        itemStringField(item, "post_id")
      );
    case "dewu":
    case "weibo":
      return itemStringField(item, "post_id");
    case "toutiao":
      return itemStringField(item, "post_id");
    case "wechat":
      return (
        itemStringField(item, "encrypted_object_id") ||
        itemStringField(item, "object_id")
      );
    case "zhihu":
      return (
        itemStringField(item, "content_id") ||
        itemStringField(item, "content_url")
      );
    case "instagram":
      return itemStringField(item, "post_id");
    case "x":
      return itemStringField(item, "post_id");
    case "haokan":
    case "youtube":
      return itemStringField(item, "video_id");
    case "tiktok":
      return (
        itemStringField(item, "post_id") ||
        itemStringField(item, "aweme_id")
      );
    default:
      return undefined;
  }
}

function xhsContentItemFingerprint(operation, item) {
  if (
    operation.platform.id !== "xhs" ||
    !shouldDeduplicateContentItems(operation)
  ) {
    return undefined;
  }
  const authorId = itemStringField(item?.author, "user_id");
  const publishTime = itemStringField(item, "publish_time");
  const publishTimeNumber = Number(publishTime);
  const coverToken = xhsImageUrlToken(item?.cover_image_url);
  if (
    !authorId ||
    !publishTime ||
    !Number.isFinite(publishTimeNumber) ||
    publishTimeNumber <= 0 ||
    !coverToken
  ) {
    return undefined;
  }
  return `${authorId}\t${publishTime}\t${coverToken}`;
}

function xhsImageUrlToken(imageUrl) {
  const urlValue = stringValue(imageUrl);
  if (!urlValue) {
    return undefined;
  }
  let pathname;
  try {
    pathname = new URL(urlValue).pathname;
  } catch {
    return undefined;
  }
  let token = pathname.replace(/^\/+/, "");
  const webpicContentIndex = token.indexOf("/c/");
  if (webpicContentIndex !== -1) {
    token = token.slice(webpicContentIndex + 3);
  }
  token = token.split("!", 1)[0];
  return token || undefined;
}

function itemStringField(item, field) {
  if (!item || typeof item !== "object") {
    return undefined;
  }
  return stringValue(item[field]);
}

function stringValue(value) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  return String(value);
}

function mergeParentContextData(current, pageData) {
  return {
    ...current,
    ...pickDefinedFields(pageData, [
      "note_id",
      "aweme_id",
      "photo_id",
      "content_id",
      "content_url",
      "comment_object_id",
      "comment_object_type",
      "post_id",
      "object_id",
      "object_nonce_id",
      "video_url",
      "reply_token",
      "review_categories",
      "review_tags",
    ]),
  };
}

function pickDefinedFields(source, fields) {
  if (!source || typeof source !== "object") {
    return {};
  }
  const picked = {};
  for (const field of fields) {
    if (source[field] !== undefined && source[field] !== null && source[field] !== "") {
      picked[field] = source[field];
    }
  }
  return picked;
}

function itemsForRemainingLimit(items, collectedItemCount, maxItems) {
  if (maxItems === undefined) {
    return items;
  }
  const remaining = maxItems - collectedItemCount;
  return remaining > 0 ? items.slice(0, remaining) : [];
}

function appendItemsWithLimit(target, source, maxItems) {
  if (maxItems === undefined) {
    target.push(...source);
    return;
  }
  const remaining = maxItems - target.length;
  if (remaining <= 0) {
    return;
  }
  target.push(...source.slice(0, remaining));
}

function reachedMaxItems(items, maxItems) {
  return maxItems !== undefined && items.length >= maxItems;
}

function readNextPageMarker(operation, pageData) {
  const token = pageData?.next_page_token;
  return typeof token === "string" && token ? token : undefined;
}

function nextMarkerName() {
  return "next_page_token";
}

function initialPaginationMarkers(operation) {
  const marker = currentPageMarker(operation);
  return marker === undefined ? new Set() : new Set([String(marker)]);
}

function currentPageMarker(operation) {
  return operation.arguments.page_token;
}

function operationWithNextPageMarker(operation, nextMarker) {
  const nextOperation = cloneDirectOperation(operation);
  nextOperation.arguments.page_token = nextMarker;
  delete nextOperation.arguments.page;
  return nextOperation;
}

function buildPaginatedData({
  operation,
  lastPageData,
  parentContextData,
  items,
  pageCount,
  nextMarker,
  stoppedBySinceDays,
}) {
  const data = {
    ...(lastPageData && typeof lastPageData === "object" ? lastPageData : {}),
    ...parentContextData,
    items,
    page_count: pageCount,
    item_count: items.length,
  };
  delete data.next_page;
  data.next_page_token = nextMarker || "";
  if (stoppedBySinceDays) {
    data.stopped_by_since_days = true;
  }
  return data;
}

async function attachRepliesToCommentItems(operation, items, pageData) {
  const decorated = [];
  for (const item of items) {
    const comment = { ...item };
    if (commentMayHaveReplies(comment)) {
      const repliesOperation = buildRepliesOperationForComment(
        operation.platform,
        comment,
        operation.arguments,
        pageData
      );
      repliesOperation.sourceAttribution = operation.sourceAttribution
        ? { ...operation.sourceAttribution }
        : undefined;
      let repliesData;
      try {
        repliesData = await collectPaginatedDirectData(
          repliesOperation,
          { all: true, pages: undefined, maxItems: undefined },
          { includeReplies: false }
        );
      } catch (error) {
        const partial = error.partialOutput?.data;
        comment.replies = partial?.items ?? [];
        comment.replies_page_count = partial?.page_count ?? 0;
        comment.replies_next_page_token = partial?.next_page_token ?? "";
        comment.replies_partial = true;
        comment.replies_error = error.structuredContent ?? { message: error.message };
        error.partialCommentItems = [
          ...decorated,
          comment,
          ...items.slice(decorated.length + 1).map(pending => ({ ...pending, replies_pending: true })),
        ];
        throw error;
      }
      comment.replies = repliesData.items;
      comment.replies_page_count = repliesData.page_count;
      comment.replies_next_page_token = repliesData.next_page_token || "";
    } else {
      comment.replies = [];
      comment.replies_page_count = 0;
      comment.replies_next_page_token = "";
    }
    decorated.push(comment);
  }
  return decorated;
}

function commentMayHaveReplies(comment) {
  if (typeof comment.reply_count === "number") {
    return comment.reply_count > 0;
  }
  const replyCount = parseNonNegativeIntegerString(comment.reply_count);
  if (replyCount !== undefined) {
    return replyCount > 0;
  }
  if (typeof comment.has_replies === "boolean") {
    return comment.has_replies;
  }
  return true;
}

function parseNonNegativeIntegerString(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function buildRepliesOperationForComment(platform, comment, parentArguments, parentData) {
  if (!comment.comment_id) {
    throw new Error("Cannot fetch comment replies because comment_id is missing.");
  }
  switch (platform.id) {
    case "xhs":
      {
        const noteId = comment.note_id || parentArguments.note_id || parentData?.note_id;
        if (!noteId) {
          throw new Error("Cannot fetch XHS comment replies because note_id is missing.");
        }
        return buildDirectOperation(
          "sub-comments",
          {
            tool: "xhs_get_note_sub_comments_by_comment_id",
            toolArguments: {
              note_id: noteId,
              comment_id: comment.comment_id,
            },
          },
          platform
        );
      }
    case "douyin":
      {
        const awemeId = comment.aweme_id || parentArguments.aweme_id || parentData?.aweme_id;
        if (!awemeId) {
          throw new Error("Cannot fetch Douyin comment replies because aweme_id is missing.");
        }
        return buildDirectOperation(
          "replies",
          {
            tool: "douyin_get_video_comment_replies_by_comment_id",
            toolArguments: {
              aweme_id: awemeId,
              comment_id: comment.comment_id,
            },
          },
          platform
        );
      }
    case "kuaishou":
      {
        const photoId = comment.photo_id || parentArguments.photo_id || parentData?.photo_id;
        if (!photoId) {
          throw new Error("Cannot fetch Kuaishou comment replies because photo_id is missing.");
        }
        return buildDirectOperation(
          "replies",
          {
            tool: "kuaishou_get_video_comment_replies_by_comment_id",
            toolArguments: {
              photo_id: photoId,
              comment_id: comment.comment_id,
            },
          },
          platform
        );
      }
    case "weibo":
      {
        const postId = comment.post_id || parentArguments.post_id || parentData?.post_id;
        if (!postId) {
          throw new Error("Cannot fetch Weibo comment replies because post_id is missing.");
        }
        return buildDirectOperation(
          "replies",
          {
            tool: "weibo_get_post_comment_replies_by_comment_id",
            toolArguments: {
              post_id: postId,
              comment_id: comment.comment_id,
            },
          },
          platform
        );
      }
    case "toutiao":
      return buildDirectOperation(
        "replies",
        {
          tool: "toutiao_get_post_comment_replies_by_comment_id",
          toolArguments: {
            comment_id: comment.comment_id,
          },
        },
        platform
      );
    case "wechat":
      {
        const objectId =
          comment.object_id || parentArguments.object_id || parentData?.object_id;
        const objectNonceId =
          comment.object_nonce_id ||
          parentArguments.object_nonce_id ||
          parentData?.object_nonce_id;
        if (!objectId || !objectNonceId) {
          throw new Error("Cannot fetch WeChat Channels comment replies because object_id or object_nonce_id is missing.");
        }
        return buildDirectOperation(
          "replies",
          {
            tool: "wechat_get_video_comment_replies_by_comment_id",
            toolArguments: {
              object_id: objectId,
              object_nonce_id: objectNonceId,
              comment_id: comment.comment_id,
            },
          },
          platform
        );
      }
    default:
      throw new Error(`Unsupported comment reply platform: ${platform.id}.`);
  }
}

function directCliUserAgent() {
  // Check presence only; never read or transmit the conversation ID.
  const codex = Object.hasOwn(process.env, "CODEX_THREAD_ID");
  const claudeCode = process.env.CLAUDECODE === "1";
  const workbuddyName = Object.hasOwn(process.env, "WORKBUDDY_APP_NAME");
  const workbuddyVersion = Object.hasOwn(process.env, "WORKBUDDY_APP_VERSION");
  const coze = Object.hasOwn(process.env, "COZE_CLI_PLATFORM");
  const hostHints = [
    codex && "codex",
    claudeCode && "claude-code",
    workbuddyName && workbuddyVersion && "workbuddy",
    coze && "coze",
  ].filter(Boolean);
  const hostHint = hostHints.length === 1 ? hostHints[0] : "unknown";
  const userAgent = `${PACKAGE_NAME}/${PACKAGE_VERSION} (host-hint=${hostHint})`;
  if (hostHint !== "unknown") return userAgent;

  let reason = "no-marker";
  if (hostHints.length > 1) {
    reason = "conflict";
  } else if (workbuddyName || workbuddyVersion) {
    reason = "partial-marker";
  }
  return `${userAgent} (host-hint-reason=${reason})`;
}

function directRequestHeaders(sourceAttribution = {}) {
  const headers = {
    Authorization: `Bearer ${readDirectApiKey()}`,
    "User-Agent": directCliUserAgent(),
  };
  if (sourceAttribution.sourceClient) {
    headers[SOURCE_CLIENT_HEADER] = sourceAttribution.sourceClient;
  }
  if (sourceAttribution.sourcePlatform) {
    headers[SOURCE_PLATFORM_HEADER] = sourceAttribution.sourcePlatform;
  }
  if (sourceAttribution.sourceSkill) {
    headers[SOURCE_SKILL_HEADER] = sourceAttribution.sourceSkill;
  }
  return headers;
}

async function callMcpBackend(
  operation,
  { requestDeadlineMs, requestTimeoutMs, preserveRequestTimeout = false } = {}
) {
  ensureSupportedNodeVersion();
  const { platform, tool } = operation;
  const headers = directRequestHeaders(operation.sourceAttribution || {});
  const { Client, StreamableHTTPClientTransport } = await loadMcpSdkModules();
  const upstreamUrl = resolveUpstreamUrl(platform);
  const client = new Client(
    { name: PACKAGE_NAME, version: PACKAGE_VERSION },
    { capabilities: {} }
  );
  const transport = new StreamableHTTPClientTransport(new URL(upstreamUrl), {
    requestInit: {
      headers,
    },
  });

  try {
    const transcriptConnectOptions = transcriptMcpRequestOptions(operation, {
      requestDeadlineMs,
      requestTimeoutMs,
    });
    await connectMcpClient(client, transport, transcriptConnectOptions);
    const result = await client.callTool(
      {
        name: tool,
        arguments: operation.arguments,
      },
      undefined,
      transcriptMcpRequestOptions(operation, {
        requestDeadlineMs,
        requestTimeoutMs,
      })
    ).catch(error => {
      if (tool === "wecom_write_records" && isMcpRequestTimeoutError(error)) {
        throw new Error("企微批量写入等待超时，结果待核对。请先到目标表核对哪些行已写入，确认未发送的行可以补写。请勿直接重新提交整批。");
      }
      throw error;
    });
    if (result.isError) {
      const errorMessage =
        result.structuredContent?.message ||
        extractTextContent(result.content) ||
        `MCP tool ${tool} returned an error.`;
      const error = new Error(errorMessage);
      error.structuredContent = result.structuredContent;
      throw error;
    }
    return result.structuredContent ?? result;
  } catch (error) {
    if (preserveRequestTimeout && isMcpRequestTimeoutError(error)) {
      throw error;
    }
    throw formatDirectCallError({ error, operation, upstreamUrl });
  } finally {
    await client.close().catch(() => {});
  }
}

function isMcpRequestTimeoutError(error) {
  return error?.code === MCP_REQUEST_TIMEOUT_ERROR_CODE;
}

async function connectMcpClient(client, transport, requestOptions) {
  if (requestOptions?.timeout === undefined) {
    await client.connect(transport, requestOptions);
    return;
  }
  await withMcpRequestTimeout(
    client.connect(transport, requestOptions),
    requestOptions.timeout,
    () => client.close().catch(() => {})
  );
}

function transcriptMcpRequestOptions(
  operation,
  { requestDeadlineMs, requestTimeoutMs }
) {
  if (operation.operation !== "transcript") {
    return undefined;
  }
  if (requestDeadlineMs !== undefined) {
    return {
      timeout: Math.max(Math.ceil(requestDeadlineMs - Date.now()), 1),
    };
  }
  return {
    timeout: requestTimeoutMs ?? TRANSCRIPT_MCP_CALL_TIMEOUT_MS,
  };
}

async function withMcpRequestTimeout(promise, timeoutMs, onTimeout) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(mcpRequestTimeoutError(timeoutMs));
      Promise.resolve(onTimeout?.()).catch(() => {});
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
}

function mcpRequestTimeoutError(timeoutMs) {
  const error = new Error("Request timed out");
  error.code = MCP_REQUEST_TIMEOUT_ERROR_CODE;
  error.data = { timeout: timeoutMs };
  return error;
}

function readDirectApiKey() {
  const { apiKey } = resolveApiKey();
  if (!apiKey) {
    throw new Error(
      `Missing API Key. Set ${PRIMARY_API_KEY_ENV} before running direct CLI calls. Alternatively, run npx -y ${PACKAGE_SPEC} auth login to save a private CLI credential. Check npx -y ${PACKAGE_SPEC} auth status in the actual execution environment before reconfiguring.`
    );
  }
  return apiKey;
}

async function loadMcpSdkModules() {
  if (!mcpSdkModules) {
    const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
      import("@modelcontextprotocol/sdk/client/index.js"),
      import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
    ]);
    mcpSdkModules = { Client, StreamableHTTPClientTransport };
  }
  return mcpSdkModules;
}

function formatDirectCallError({ error, operation, upstreamUrl }) {
  const message = error?.message || String(error);
  if (error?.structuredContent) {
    return error;
  }
  return new Error(
    `Direct CLI call failed for ${operation.platform.id}/${operation.operation} at ${upstreamUrl}: ${message}`
  );
}

function extractTextContent(content) {
  if (!Array.isArray(content)) {
    return undefined;
  }
  return content
    .filter((item) => item?.type === "text" && item.text)
    .map((item) => item.text)
    .join("\n")
    .trim();
}

if (isMainModule()) {
  await main();
}
