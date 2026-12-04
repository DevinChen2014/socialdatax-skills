# SocialDataX CLI Command Reference

This reference covers the additional direct CLI commands for discovery, products, creator analytics, WeChat Official Accounts, Baidu Tieba, Haokan, Douban, Heimao, Dewu, account points, API documentation, and six more transcript platforms. See [README](./README.md) for installation and the existing content, comment, creator, download, and transcript commands.

For hosted requests, use existing `SOCIALDATAX_API_KEY` credentials or run `auth login` in your own terminal; `auth status` checks the effective environment/private-file source without a paid call. Obtain or manage your key at <https://socialdatax.com>. Run commands with `npx -y socialdatax-skills@latest`; use `<platform> <action> --help` to inspect the installed version. Angle-bracket values are placeholders: replace them with the user’s keyword, returned ID, URL or token.

## Shared options and input rules

- All commands accept `--pretty`, `--source-client`, `--source-platform`, and `--source-skill`. Installed skills supply attribution automatically; preserve it when adapting their examples.
- A command with multiple input variants accepts exactly one variant, for example `--sku-id` or `--url`, or transcript `--url`, content ID, or `--job-id`. Required flags in the tables apply to that variant.
- Only variants listing `--page-token` support `--pages <n>` and `--max-items <n>`. These variants also accept `--all` except `tieba search`, `haokan search`, `hongguo search`, the four Douban searches, `heimao search`, `dewu search`, and `wechat mp-account-search`. These searches fetch one page by default. Use `--pages <n>` to fetch multiple pages in one invocation. Omit the token for the first page. To continue, pass the full returned `next_page_token` unchanged with the same search and filter inputs. An empty token ends pagination. `--all` follows the available token chain and does not guarantee complete platform-wide results.
- If `--max-items` stops partway through a page, resuming with `next_page_token` starts at the next upstream page and skips the items left out of the truncated page. Use `--pages <n>` without `--max-items` to retrieve complete pages before resuming.
- Boolean filters take `true` or `false`. Nullable integer filters accept `null` or an integer. Omitted optional flags use the shown service default.
- Array filters use JSON, for example `--content-types '["comic","image_text"]'`.

- Transcript commands also accept positive `--max-wait-seconds <seconds>`. They poll the same job; when interrupted or the wait window ends, continue with `transcript --job-id "<job_id>"`. Do not resubmit an unfinished job. If a later poll fails, the CLI exits with status 1 and prints `partial: true`, the latest task result with `data.job_id`, and the original error. Resolve the error before continuing the same job with the same options.
- All eleven supported platform `transcript` commands accept `--srt-output <file>` to save returned timed segments as UTF-8 SRT after success. Standard output remains the original JSON; the saved path is reported on stderr. The parent directory must exist and be writable, and existing files are never overwritten. Failed or unfinished jobs produce no subtitle file; unfinished jobs can continue with the same `--job-id` and `--srt-output`. Missing or invalid timing causes an export error while preserving the job JSON; do not resubmit the video to retry a local export failure.

```bash
npx -y socialdatax-skills@latest douyin transcript --url "<video_url_or_share_text>" --srt-output ./video.srt --pretty
npx -y socialdatax-skills@latest douyin transcript --job-id "<existing_job_id>" --srt-output ./video.srt --pretty
```

## Live Photos

Use `live-photo generate` with one of `--file`, `--url`, or `--image-id`. Optional effects are `push`, `pan`, and `diagonal`, with strength `low` or `medium`. A successful generation costs 1 point and returns an Apple JPG/MOV ZIP, an Android Motion Photo JPG, and an MP4 preview.

```bash
npx -y socialdatax-skills@latest live-photo generate --file ./photo.jpg --pretty
npx -y socialdatax-skills@latest live-photo get --job-id "<job_id>" --pretty
```

The CLI prints the `job_id` of a newly submitted pending task to stderr before polling for up to 60 seconds. Use that ID to query the same task if the wait ends, a query fails, or you interrupt the command.

## WeCom Smart Sheet

`wecom template` returns the native template with sheets for works, author profiles, and comments, plus the binding page. Bind each target sheet through that page and use the same SocialDataX account in the CLI. Use the existing platform commands to fetch the data.

```bash
npx -y socialdatax-skills@latest wecom template --pretty
npx -y socialdatax-skills@latest wecom fields --target "<binding name>" --pretty
npx -y socialdatax-skills@latest wecom write --target "<binding name>" --row-key "post:xhs:<note ID>" --pretty < values.json
npx -y socialdatax-skills@latest wecom write-batch --target "<binding name>" --pretty < records.json
```

Use the field IDs from `wecom fields` as the keys in `values.json`, for example `{"fTitle":"Title","fNote":"Follow up"}`. Use stable row keys such as `author:xhs:<user ID>` or `comment:xhs:<note ID>:<comment ID>` to update the same record on the next sync. A write conflict ends the current sync. Refresh the selected source before trying again.

For `write-batch`, pass a JSON array of 1 to 100 `{"row_key":"lead:001","values":{"fTitle":"Title"}}` objects with distinct row keys. Results are in `data.records` in input order, with a status for each row. `confirmed_fields` lists values verified against the receipt. Check other values on the sheet. To recover pending first writes, load their pending status on the binding page before checking the sheet. Register the rows you find or abandon reservations for rows you confirm were never written. For more than 100 rows, get the user's confirmation before writing and send batches of at most 100.

## Share links, Official Account image posts, and Hongguo

Comments accept exactly one of `--series-id` or `--url` (a series share URL or full share text). Replies still require `--series-id` and `--comment-id`; use `data.items[].series_id` and `data.items[].comment_id` returned by comments, including the URL entrypoint.

Hongguo whole-series reviews use `comments`/`replies`; single-episode video comments use separate `video-comments`/`video-replies` commands. Each API/MCP call returns one page:

```bash
npx -y socialdatax-skills@latest hongguo comments --series-id "<series_id>" --pretty
npx -y socialdatax-skills@latest hongguo comments --url "<series_share_url_or_text>" --pretty
npx -y socialdatax-skills@latest hongguo replies --series-id "<series_id>" --comment-id "<comment_id>" --level 2 --pretty
npx -y socialdatax-skills@latest hongguo video-comments --video-id "<video_id>" --pages 2 --pretty
npx -y socialdatax-skills@latest hongguo video-comments --url "<episode_share_url_or_text>" --pretty
npx -y socialdatax-skills@latest hongguo video-replies --video-id "<video_id>" --comment-id "<comment_id>" --pages 2 --pretty
```

Business fields are in `data.items`: reviews provide `series_id`, `comment_id`, `content`, `author`, `create_time`, `like_count`, `reply_count` and `rating`; replies also identify the root review and reply target. Each item includes `series_id` and its own `comment_id`; reply items also include `parent_comment_id` for the list parent. Pass the complete `data.next_page_token` unchanged as `--page-token`, preserving the series/reply context. An empty token ends pagination; `data.comment_count` or `data.reply_count` can be null and must not determine completion; `data.items[].reply_count` is the reply count of that item. `--level 3` takes a parent reply ID for nested replies. CLI `--pages` and `--all` reuse the existing collector; `--include-replies` is not supported. Single-episode comments have the same business fields except `rating`, and include `video_id`. `video-replies` requires `video_id` and the root video `comment_id` and does not accept `--level`; keep the series, video and root comment unchanged for continuation. Do not mix whole-series and video tokens. HTTP/MCP preserve native duplicate rows; the CLI collector deduplicates by `comment_id`.

```bash
npx -y socialdatax-skills@latest xhs share-link --note-id "<note_id>" --pretty
npx -y socialdatax-skills@latest xhs share-link --url "<complete_note_url_or_share_text>" --pretty
npx -y socialdatax-skills@latest wechat detail --object-id "<object_id>" --pretty
npx -y socialdatax-skills@latest wechat image-post-search --keyword "<keyword>" --sort-type hot --pages 2 --pretty
npx -y socialdatax-skills@latest wechat mp-account-image-posts --account-id "<account_id>" --pages 2 --pretty
npx -y socialdatax-skills@latest hongguo search --keyword "<keyword>" --content-types '["comic","image_text"]' --pages 2 --pretty
npx -y socialdatax-skills@latest hongguo series-detail --series-id "<series_id>" --pretty
npx -y socialdatax-skills@latest hongguo series-detail --url "<series_share_url_or_text>" --pretty
```

- `xhs share-link` accepts exactly one of `--note-id` or `--url`. Preserve complete returned links, including query parameters.
- `wechat detail` accepts exactly one of `--object-id`, `--encrypted-object-id`, or `--url`; existing encrypted-ID and URL inputs remain supported.
- `wechat image-post-search` searches Official Account image posts, distinct from video search and article search. `--sort-type` accepts `general` (default), `time_descending`, or `hot`. `wechat mp-account-image-posts` lists an account's image posts.
- `hongguo search` uses the general search tab, not separate series/video tabs. Optional `--content-types` accepts a JSON array of up to six values: `live_action`, `comic`, `ai_drama`, `film_tv`, `short_video`, `image_text`. Omit it or pass `[]` for no type filter. Search results may contain series, films, short videos and image-text posts.
- Both image-post commands and `hongguo search` support `--page-token`, `--pages`, and `--max-items`; preserve the full continuation token and original filters. Hongguo search requires bounded `--pages` rather than `--all`.
- `hongguo series-detail` accepts exactly one of `--series-id` or `--url` and returns details with the episode list. Share links/text follow the service's supported formats. It does not download video; use `hongguo download-media` for a selected episode.

## Choose a command

| Need | Commands |
| --- | --- |
| Find accounts or channels | `user-search`; YouTube `channel-search` |
| Refine a query | `search-suggestions`; Instagram `tag-search` |
| Identify a note's sharer, summary and author | `xhs share-info` |
| Get a note share link | `xhs share-link` |
| Official Account image posts | `wechat image-post-search`, `wechat mp-account-image-posts` |
| Hongguo search and series details | `hongguo search`, `hongguo series-detail` |
| Product research | XHS / Douyin `product-search`, `product-detail`, `product-reviews`; XHS review reply commands |
| Creator commercial analytics | XHS `pgy-creator-*` |
| Official Account articles and accounts | WeChat `article-search`, `mp-account-search`, `mp-account-info`, `mp-account-articles`, `article-comments`, `article-replies` |
| Tieba communities and discussions | `tieba` forum, search, detail, comment and user commands below |
| Haokan videos and creators | `haokan` search, hot-search, detail, comment and user commands below |
| Facebook discussions | `facebook comments`, `facebook replies` |
| Credits and API documentation | `account balance`; `docs search`, `docs operation`, `docs openapi` |
| Video speech-to-text | `transcript` on Bilibili, Zhihu, Instagram, X, TikTok and YouTube, plus the five platforms in README |

## Platform boundaries

XHS `search-images` returns individual images with associated notes. Search video notes with `xhs search --note-type video`; this search command also supports sort and publish-time filters. `topic-notes` accepts a page ID or topic URL. Product reviews require a full SKU ID; reply commands use review IDs returned by the preceding review/reply list.

For XHS Pugongying nickname discovery, use `pgy-creator-search --keyword "<nickname>"`; it does not accept a creator ID or profile URL as its search term. Other XHS Pugongying creator commands use the 24-character lowercase hexadecimal creator user ID. `--note-scope daily|cooperation` selects daily or cooperation notes on the commands that expose it. These commands provide commercial analytics; the existing `pgy-detail` command reads commercial note details.

Tieba `search-suggestions` returns forum suggestions, not posts or users, and has no pagination. `user-search` is also first-page only. Use an exact `forum_name` returned by discovery for `forum-detail`, `forum-posts`, or `forum-search`; featured-only forum browsing uses default sorting. `detail` and `comments` accept a thread ID or post URL. Replies require both thread and comment IDs. User commands accept either a user ID or profile URL.

Use `docs search --platform-id baidu-tieba` for Tieba API docs; the direct CLI platform command is `tieba`. Documentation search uses `--offset` and `--limit`, not page tokens. Copy a returned operation ID into `docs operation`. `docs openapi` returns the OpenAPI document.

Bilibili transcripts process one part: a URL with `?p=N` selects that part, while a BV ID selects P1. Zhihu `--zvideo-id` is for independent videos; video answers use their answer URL. Instagram supports regular video posts and Reels, excluding photo/carousel posts. X processes the current post’s first available MP4 video. YouTube accepts a video URL or video ID; TikTok accepts a video URL or aweme_id.

## Commands and parameters

### Facebook (facebook)

`facebook comments` accepts `--post-id` or `--url` for a standard post. For a Reel, use the `post_id` returned by Facebook detail. `--sort-type` accepts `default` (most relevant) and `time_descending` (newest first).

`facebook replies` takes `--post-id` from the comments result and `--comment-id` and `--reply-token` from the same first-level comment.

Both commands accept `--pages`, `--all`, and `--page-token`. To resume `facebook comments`, pass `next_page_token` as `--page-token` with the same `--post-id` or `--url` and the same `--sort-type` as the original call. For `facebook replies`, keep the same `--post-id`, `--comment-id`, and `--reply-token`. When collecting pages, the CLI keeps the first occurrence of each `comment_id` within that invocation. If you resume in a separate invocation, overlapping comments can appear in both batches.

If MCP returns `upstream_pagination_stalled` or `pagination_account_unavailable`, the CLI stops without another request and exits with status `1`. If any pages succeeded in the current invocation, their items are printed with `partial: true` and an empty `data.next_page_token`. If the first request fails, the error goes to stderr and stdout is empty. A temporarily busy account keeps the failed page token available for a later attempt when there are partial results.

During page collection, a repeated `next_page_token` also stops further requests and clears `data.next_page_token`. If the page or item limit has already been reached, the CLI exits with status `0`. If another page was still needed, it exits with status `1` and prints a partial result.

Each successful page request is billed separately, including empty pages. In merged output, `data.points` shows the charge and resulting balance for the last successful page. The server releases the points reserved for a request that returns `upstream_pagination_stalled` or `pagination_account_unavailable`. A successful page is billed even if the CLI detects a repeated continuation token and stops.

### Xiaohongshu / XHS / RedNote (xhs)

#### `xhs user-search`

```sh
npx -y socialdatax-skills@latest xhs user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `xhs search-suggestions`

```sh
npx -y socialdatax-skills@latest xhs search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |

#### `xhs search-images`

```sh
npx -y socialdatax-skills@latest xhs search-images --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `xhs product-search`

```sh
npx -y socialdatax-skills@latest xhs product-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `xhs product-detail`

Input variant: `--sku-id`.

```sh
npx -y socialdatax-skills@latest xhs product-detail --sku-id "<sku_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--sku-id` | yes | string | — |

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest xhs product-detail --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

#### `xhs product-reviews`

When merging multiple pages, the CLI removes duplicate `review_id` values and keeps the first record encountered. Deduplication only applies within that CLI run.

```sh
npx -y socialdatax-skills@latest xhs product-reviews --sku-id "<sku_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--sku-id` | yes | string | — |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | general,time_descending | default: "general" |
| `--has-image` | no | boolean | default: false |

#### `xhs product-review-replies`

```sh
npx -y socialdatax-skills@latest xhs product-review-replies --review-id "<review_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--review-id` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `xhs product-review-reply-replies`

```sh
npx -y socialdatax-skills@latest xhs product-review-reply-replies --review-id "<review_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--review-id` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `xhs pgy-creator-search`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-search --keyword "你好竹子" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | nonempty nickname search string | not guaranteed exact matching |
| `--page-token` | no | string | default: ""; pass the complete returned token with the same keyword |

Each successful request, including empty results, costs 20 points; failed requests are not charged. A command defaults to one page. Explicit `--pages` or `--all` requests additional pages at 20 points per successful page. End only when `next_page_token` is empty; fewer than 20 items can still have a next page. Hidden, unknown-visibility or missing CNY quotes return null; visible zero is preserved and does not mean free collaboration. Use ordinary `user-search` for ordinary accounts, and `pgy-creator-profile` with a returned full `user_id` for detailed creator data.

#### `xhs pgy-creator-profile`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-profile --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |

#### `xhs pgy-creator-notes`

```bash
npx -y socialdatax-skills@latest xhs pgy-creator-notes --user-id "<user_id>" --note-scope cooperation --pretty
npx -y socialdatax-skills@latest xhs pgy-creator-notes --user-id "<user_id>" --note-scope cooperation --page-token "<next_page_token>" --pretty
```

`--note-scope all|cooperation` defaults to `all`, including daily and cooperation notes. Returns up to 8 recent notes per page, newest first, with all-traffic read counts, likes, collections, and nullable cooperation brand names. This is not full history and does not accept custom dates or the statistics selectors `--period-days`, `--note-type`, and `--traffic-scope`. Preserve the full `next_page_token` and keep creator and scope unchanged; an empty token ends pagination. `cover_image_url` is the note cover image URL for list display; null when missing. Successful calls, including empty results, cost 20 points; failures are not charged. Use `pgy-creator-notes-performance` for summary statistics and ordinary `user-posts` for broader public history. `cooperation_brand_name` is the platform-labeled cooperation brand name for this note; null when unlabeled or unavailable, which does not mean there is no cooperation.

In merged CLI output, `points.cost` and `points.balance` refer to the last successful page. Total cost for this command is `page_count * 20` points, including successful empty pages; 3 successful pages cost 60 points.

#### `xhs pgy-creator-notes-performance`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-notes-performance --user-id "<user_id>" --period-days 30 --note-type all --traffic-scope all --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |
| `--note-scope` | no | daily,cooperation | default: "daily" |
| `--period-days` | no | 30,90 | default: 30 |
| `--note-type` | no | all,image,video | default: "all" |
| `--traffic-scope` | no | all,organic | default: "all" |

The response echoes all statistics selectors. Only these two PGY creator commands accept the three filters; a 90-day window does not guarantee 90 trend points.

#### `xhs pgy-creator-fans-profile`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-fans-profile --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |

#### `xhs pgy-creator-fans-summary`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-fans-summary --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |

#### `xhs pgy-creator-metrics-trend`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-metrics-trend --user-id "<user_id>" --period-days 30 --note-type all --traffic-scope all --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |
| `--note-scope` | no | daily,cooperation | default: "daily" |
| `--period-days` | no | 30,90 | default: 30 |
| `--note-type` | no | all,image,video | default: "all" |
| `--traffic-scope` | no | all,organic | default: "all" |

The response echoes all statistics selectors. Only these two PGY creator commands accept the three filters; a 90-day window does not guarantee 90 trend points.

#### `xhs pgy-creator-commercial-overview`

```sh
npx -y socialdatax-skills@latest xhs pgy-creator-commercial-overview --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[0-9a-f]{24}$ |
| `--note-scope` | no | daily,cooperation | default: "daily" |

#### `xhs topic-notes`

Input variant: `--page-id`.

```sh
npx -y socialdatax-skills@latest xhs topic-notes --page-id "<page_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--page-id` | yes | string | — |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | hot,time_descending | default: "hot" |

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest xhs topic-notes --url "<topic_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | hot,time_descending | default: "hot" |

#### `xhs resolve-user-id`

Use this only to convert an encrypted user ID on its own. For user information or posts, pass the existing user ID or profile URL directly to `xhs user-info` or `xhs user-posts`; no separate conversion is needed.

```sh
npx -y socialdatax-skills@latest xhs resolve-user-id --encrypted-user-id "<encrypted_user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--encrypted-user-id` | yes | string | — |

#### `xhs share-info`

Read the sharer, note summary and author from a Xiaohongshu / XHS note share short link or complete share text. Use `xhs detail` for the full note content. Share information does not include the sharing time.

```sh
npx -y socialdatax-skills@latest xhs share-info --share-text "<note_share_short_url_or_full_share_text>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--share-text` | yes | string | non-empty; preserve the complete share text |

### Douyin (douyin)

#### `douyin user-search`

```sh
npx -y socialdatax-skills@latest douyin user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |
| `--follower-count-range` | no | all,under_1k,1k_to_10k,10k_to_100k,100k_to_1m,over_1m | default: "all" |
| `--user-type` | no | all,regular_user,enterprise_verified,individual_verified | default: "all" |

#### `douyin search-suggestions`

```sh
npx -y socialdatax-skills@latest douyin search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |

#### `douyin product-search`

```sh
npx -y socialdatax-skills@latest douyin product-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | general,sales_descending,price_ascending,price_descending | default: "general" |
| `--min-price` | no | integer,null | 单位：元；default: null（不限）; exclusiveMinimum: 0; min <= max |
| `--max-price` | no | integer,null | 单位：元；default: null（不限）; exclusiveMinimum: 0; min <= max |
| `--only-live` | no | boolean | default: false |
| `--dispatch-within-24h` | no | boolean | default: false |
| `--shipping-insurance` | no | boolean | default: false |
| `--seven-day-return` | no | boolean | default: false |
| `--selling-point` | no | all,high_sales,high_rating | default: "all" |
| `--official-store` | no | boolean | default: false |

#### `douyin product-detail`

Input variant: `--product-id`.

```sh
npx -y socialdatax-skills@latest douyin product-detail --product-id "<product_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--product-id` | yes | string | — |

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest douyin product-detail --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

#### `douyin product-reviews`

Read initial reviews, follow-ups, images, videos, and merchant replies. Each page contains up to 20 initial review records, with follow-ups nested in `additional_reviews` and not counted separately in `items` or `total_review_count`; the returned review collection may be smaller than the product page total.

When merging multiple pages, the CLI removes duplicate `review_id` values and keeps the first record encountered. Deduplication only applies within that CLI run; `total_review_count` remains the platform-reported collection total. For full collection, use `--sort-type time_descending`.

Input variant: `--product-id`.

```sh
npx -y socialdatax-skills@latest douyin product-reviews --product-id "<product_id>" --review-category negative --sort-type time_descending --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--product-id` | yes | string | — |
| `--page-token` | no | string | default: ""; pass `next_page_token` unchanged with the same product, category and sort; clear it when any changes |
| `--sort-type` | no | general,time_descending | default: "general"; `time_descending` orders initial reviews newest first by initial review time; follow-ups do not change their order |
| `--review-category` | no | string | default: "" (no category filter); accepts `all`, `positive`, `neutral`, `negative`, `with_media` (images/videos), `with_additional_reviews` (follow-ups); numeric IDs are rejected |

Supported category names can be used directly without a preliminary request. When no category is specified, all reviews are returned. `review_tags` provides tag names and counts only, to show buyer concerns; tag filtering is not supported. Keep product, sort and category unchanged with `--page-token`; clear the token when changing a selector. Category and tag counts use the product page’s statistics; they are not grouped counts within the current filtered result. Category/tag statistics are omitted on later pages. When present, `review_categories` and `review_tags` are arrays; each category entry uses a supported semantic name in `category`, which can be passed unchanged to `--review-category`. Only supported categories actually provided by the platform are included. These fields never return null.

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest douyin product-reviews --url "<product_url_or_share_text>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--page-token` | no | string | default: ""; keep the same product, category and sort; clear it when any changes |
| `--sort-type` | no | general,time_descending | default: "general"; `time_descending` orders initial reviews newest first by initial review time; follow-ups do not change their order |
| `--review-category` | no | string | default: "" (no category filter); accepts `all`, `positive`, `neutral`, `negative`, `with_media` (images/videos), `with_additional_reviews` (follow-ups); numeric IDs are rejected |

Supported category names can be used directly without a preliminary request. `review_categories[].category` uses the same supported values; only categories actually provided by the platform are included. Category and tag counts use the product page’s statistics; they are not grouped counts within the current filtered result. Category and tag statistics are omitted on later pages. Use the supported semantic values above; numeric IDs and Chinese display names are not accepted. Media categories include media in initial reviews or follow-ups; additional-review categories return full parent reviews with follow-ups nested in `additional_reviews`.

Category selection is limited to the supported values above. Do not invent entries or counts for categories missing from `review_categories`.

#### `douyin user-info`

This entry is selected when `--douyin-id` is supplied.

```sh
npx -y socialdatax-skills@latest douyin user-info --douyin-id "<douyin_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--douyin-id` | yes | string | — |

### TikTok (tiktok)

#### `tiktok user-search`

```sh
npx -y socialdatax-skills@latest tiktok user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1; pattern: .*\S.* |
| `--page-token` | no | string | default: "" |

#### `tiktok search-suggestions`

```sh
npx -y socialdatax-skills@latest tiktok search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1; pattern: .*\S.* |

#### `tiktok transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest tiktok transcript --url "<video_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--aweme-id`.

```sh
npx -y socialdatax-skills@latest tiktok transcript --aweme-id "<aweme_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--aweme-id` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest tiktok transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### Weibo (weibo)

#### `weibo user-search`

```sh
npx -y socialdatax-skills@latest weibo user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `weibo search-suggestions`

```sh
npx -y socialdatax-skills@latest weibo search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `weibo user-suggestions`

Get a few search-box user suggestions with profile details and live status. No pagination; use `weibo user-search` for paginated account search. Available in CLI `0.2.50` with the deployed Weibo `0.1.5` service:

```sh
npx -y socialdatax-skills@latest weibo user-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `weibo likers`

This entry is selected when `--url` is supplied.

```sh
npx -y socialdatax-skills@latest weibo likers --url "<post_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `weibo reposts`

This entry is selected when `--url` is supplied.

```sh
npx -y socialdatax-skills@latest weibo reposts --url "<post_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--page-token` | no | string | default: "" |

### Zhihu / 知乎 (zhihu)

#### `zhihu user-search`

```sh
npx -y socialdatax-skills@latest zhihu user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `zhihu search-suggestions`

```sh
npx -y socialdatax-skills@latest zhihu search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |

#### `zhihu transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest zhihu transcript --url "<video_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--zvideo-id`.

```sh
npx -y socialdatax-skills@latest zhihu transcript --zvideo-id "<zvideo_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--zvideo-id` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest zhihu transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### Instagram (instagram)

#### `instagram user-search`

```sh
npx -y socialdatax-skills@latest instagram user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1; maxLength: 256 |
| `--page-token` | no | string | default: "" |

#### `instagram tag-search`

```sh
npx -y socialdatax-skills@latest instagram tag-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1; maxLength: 256 |

#### `instagram transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest instagram transcript --url "<post_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--post-id`.

```sh
npx -y socialdatax-skills@latest instagram transcript --post-id "<post_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--post-id` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest instagram transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### X / Twitter (x)

#### `x user-replies`

Read replies authored by a creator, including self-replies. To read comments under a specific post, use `x comments` or `x replies` instead.

Choose exactly one identity:

```sh
npx -y socialdatax-skills@latest x user-replies --user-id "<user_id>" --pretty
npx -y socialdatax-skills@latest x user-replies --username "<username>" --pretty
npx -y socialdatax-skills@latest x user-replies --profile-url "<profile_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | one identity | string | mutually exclusive with username/profile URL |
| `--username` | one identity | string | mutually exclusive with user ID/profile URL |
| `--profile-url` | one identity | string | mutually exclusive with user ID/username |
| `--page-token` | no | string | use only the token returned by this user-replies chain |

Supports `--pages`, `--all`, and `--max-items`. Keep the user and identity option unchanged when continuing. An empty page with a nonempty `next_page_token` can be continued; do not reuse a `user-posts` token.

#### `x user-search`

```sh
npx -y socialdatax-skills@latest x user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `x search-suggestions`

```sh
npx -y socialdatax-skills@latest x search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `x transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest x transcript --url "<post_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--post-id`.

```sh
npx -y socialdatax-skills@latest x transcript --post-id "<post_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--post-id` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest x transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### Bilibili / 哔哩哔哩 / B站 (bilibili)

#### `bilibili user-search`

```sh
npx -y socialdatax-skills@latest bilibili user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `bilibili search-suggestions`

```sh
npx -y socialdatax-skills@latest bilibili search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |

#### `bilibili transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest bilibili transcript --url "<video_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--bvid`.

```sh
npx -y socialdatax-skills@latest bilibili transcript --bvid "<bvid>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--bvid` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest bilibili transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### Toutiao (toutiao)

#### `toutiao user-search`

```sh
npx -y socialdatax-skills@latest toutiao user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `toutiao search-suggestions`

```sh
npx -y socialdatax-skills@latest toutiao search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

### Kuaishou / Kwai (kuaishou)

#### `kuaishou search-suggestions`

```sh
npx -y socialdatax-skills@latest kuaishou search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | — |

### YouTube (youtube)

#### `youtube search-suggestions`

```sh
npx -y socialdatax-skills@latest youtube search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `youtube channel-search`

```sh
npx -y socialdatax-skills@latest youtube channel-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `youtube transcript`

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest youtube transcript --url "<video_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |

Input variant: `--video-id`.

```sh
npx -y socialdatax-skills@latest youtube transcript --video-id "<video_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--video-id` | yes | string | — |

Input variant: `--job-id`.

```sh
npx -y socialdatax-skills@latest youtube transcript --job-id "<job_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--job-id` | yes | string | — |

### WeChat Channels (wechat)

#### `wechat user-search`

```sh
npx -y socialdatax-skills@latest wechat user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `wechat article-search`

```sh
npx -y socialdatax-skills@latest wechat article-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1; maxLength: 100 |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | general,time_descending,hot | default: "general" |
| `--publish-time-range` | no | all,day,week,half_year | default: "all" |

#### `wechat mp-account-search`

```sh
npx -y socialdatax-skills@latest wechat mp-account-search --keyword "<account_name_or_keyword>" --pages 2 --pretty
```

| Flag | Required | Type / accepted values | Default |
| --- | --- | --- | --- |
| `--keyword` | yes | account name or keyword, 1–100 characters after trimming | — |
| `--account-type` | no | official_account,service_account,video_account,mini_program,sticker_account,all | official_account |
| `--page-token` | no | string | "" |

Use the `account_id` returned for an official or service account with `mp-account-info` or `mp-account-articles`. An empty page with a nonempty token can be continued with the same keyword and account type.

#### `wechat mp-account-info`

```sh
npx -y socialdatax-skills@latest wechat mp-account-info --account-id "<account_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--account-id` | yes | string | — |

#### `wechat mp-account-articles`

```sh
npx -y socialdatax-skills@latest wechat mp-account-articles --account-id "<account_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--account-id` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `wechat article-comments`

```sh
npx -y socialdatax-skills@latest wechat article-comments --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--page-token` | no | string | default: "" |

#### `wechat article-replies`

```sh
npx -y socialdatax-skills@latest wechat article-replies --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | — |
| `--comment-id` | no | string | default: "" |
| `--page-token` | no | string | default: "" |

#### `wechat share-link`

```sh
npx -y socialdatax-skills@latest wechat share-link --object-id "<object_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--object-id` | yes | string | — |

### Baidu Tieba (tieba)

#### `tieba forum-posts`

```sh
npx -y socialdatax-skills@latest tieba forum-posts --forum-name "<forum_name>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--forum-name` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | default,newest,latest_reply,hot | default: "default" |
| `--featured-only` | no | boolean | default: false |

#### `tieba forum-detail`

```sh
npx -y socialdatax-skills@latest tieba forum-detail --forum-name "<forum_name>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--forum-name` | yes | string | minLength: 1 |

#### `tieba search-suggestions`

```sh
npx -y socialdatax-skills@latest tieba search-suggestions --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `tieba user-search`

```sh
npx -y socialdatax-skills@latest tieba user-search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |

#### `tieba search-general`

```sh
npx -y socialdatax-skills@latest tieba search-general --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `tieba search`

Use `--pages <n>` for bounded pagination; `--all` is not supported.

```sh
npx -y socialdatax-skills@latest tieba search --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--keyword` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | newest,oldest,relevance | default: "newest" |

#### `tieba forum-search`

```sh
npx -y socialdatax-skills@latest tieba forum-search --forum-name "<forum_name>" --keyword "<keyword>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--forum-name` | yes | string | minLength: 1 |
| `--keyword` | yes | string | minLength: 1 |
| `--sort-type` | no | newest,relevance,relevant | default: "newest" |
| `--page-token` | no | string | default: "" |

#### `tieba replies`

```sh
npx -y socialdatax-skills@latest tieba replies --thread-id "<thread_id>" --comment-id "<comment_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--thread-id` | yes | string | pattern: ^[1-9][0-9]*$ |
| `--comment-id` | yes | string | pattern: ^[1-9][0-9]*$ |
| `--page-token` | no | string | default: "" |

#### `tieba detail`

Input variant: `--thread-id`.

```sh
npx -y socialdatax-skills@latest tieba detail --thread-id "<thread_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--thread-id` | yes | string | pattern: ^[0-9]+$ |

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest tieba detail --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | pattern: https?:// |

#### `tieba comments`

Input variant: `--thread-id`.

```sh
npx -y socialdatax-skills@latest tieba comments --thread-id "<thread_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--thread-id` | yes | string | pattern: ^[0-9]+$ |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | newest,oldest,hot | default: "hot" |

Input variant: `--url`.

```sh
npx -y socialdatax-skills@latest tieba comments --url "<url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--url` | yes | string | pattern: https?:// |
| `--page-token` | no | string | default: "" |
| `--sort-type` | no | newest,oldest,hot | default: "hot" |

#### `tieba user-info`

Input variant: `--user-id`.

```sh
npx -y socialdatax-skills@latest tieba user-info --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[1-9][0-9]{0,18}$ |

Input variant: `--profile-url`.

```sh
npx -y socialdatax-skills@latest tieba user-info --profile-url "<profile_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--profile-url` | yes | string | minLength: 1 |

#### `tieba user-posts`

Input variant: `--user-id`.

```sh
npx -y socialdatax-skills@latest tieba user-posts --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[1-9][0-9]{0,18}$ |
| `--page-token` | no | string | default: "" |

Input variant: `--profile-url`.

```sh
npx -y socialdatax-skills@latest tieba user-posts --profile-url "<profile_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--profile-url` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

#### `tieba user-forums`

Input variant: `--user-id`.

```sh
npx -y socialdatax-skills@latest tieba user-forums --user-id "<user_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--user-id` | yes | string | pattern: ^[1-9][0-9]{0,18}$ |
| `--page-token` | no | string | default: "" |

Input variant: `--profile-url`.

```sh
npx -y socialdatax-skills@latest tieba user-forums --profile-url "<profile_url>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--profile-url` | yes | string | minLength: 1 |
| `--page-token` | no | string | default: "" |

### Haokan / 好看视频 (haokan)

Video inputs accept exactly one of `--video-id` (digits) or `--url` (video page URL). User inputs accept exactly one of `--user-id` (letters, digits, `_`, or `-`) or `--profile-url`. Pass IDs as strings.

| Command | Required input | Optional pagination | MCP tool(s) |
| --- | --- | --- | --- |
| `haokan search` | `--keyword` | `--page-token`, `--pages`, `--max-items` | `haokan_search_videos` |
| `haokan user-search` | `--keyword` | `--page-token`, `--pages`, `--all`, `--max-items` | `haokan_search_users` |
| `haokan search-suggestions` | `--keyword` | none | `haokan_search_suggestions` |
| `haokan hot-search` | none | none | `haokan_get_hot_search_list` |
| `haokan detail` | video input | none | `haokan_get_video_detail_by_video_id`, `haokan_get_video_detail_by_url` |
| `haokan comments` | video input | `--page-token`, `--pages`, `--all`, `--max-items` | `haokan_get_video_comments_by_video_id`, `haokan_get_video_comments_by_url` |
| `haokan replies` | video input and `--comment-id` | `--page-token`, `--pages`, `--all`, `--max-items` | `haokan_get_comment_replies_by_video_id`, `haokan_get_comment_replies_by_url` |
| `haokan user-info` | user input | none | `haokan_get_user_info_by_user_id`, `haokan_get_user_info_by_url` |
| `haokan user-posts` | user input | `--page-token`, `--pages`, `--all`, `--max-items` | `haokan_get_user_posted_videos_by_user_id`, `haokan_get_user_posted_videos_by_profile_url` |

`hot-search` returns search terms and their popularity, not a video ranking. `search-suggestions` returns suggested queries. Neither supports pagination. `search` requires bounded `--pages` rather than `--all`.

`comments` returns top-level comments; attached replies are previews. To page through replies, use `replies` with the positive numeric `comment_id` returned by `comments`. `--include-replies` is not supported. Keep page tokens unchanged and use them only with the same command and input; an empty page can still carry a continuation token. `user-info --profile-url` maps to the MCP tool's `url` argument.

```bash
npx -y socialdatax-skills@latest haokan search --keyword "露营" --pages 2 --pretty
npx -y socialdatax-skills@latest haokan user-search --keyword "摄影" --pretty
npx -y socialdatax-skills@latest haokan search-suggestions --keyword "旅行" --pretty
npx -y socialdatax-skills@latest haokan hot-search --pretty
npx -y socialdatax-skills@latest haokan detail --url "<video_url>" --pretty
npx -y socialdatax-skills@latest haokan comments --video-id "<video_id>" --pages 2 --pretty
npx -y socialdatax-skills@latest haokan replies --video-id "<video_id>" --comment-id "<comment_id>" --all --pretty
npx -y socialdatax-skills@latest haokan user-info --profile-url "<profile_url>" --pretty
npx -y socialdatax-skills@latest haokan user-posts --user-id "<user_id>" --page-token "<next_page_token>" --pretty
```

### Douban / 豆瓣 (douban)

| Action | Required input |
| --- | --- |
| `search`, `topic-search`, `group-search` | `--keyword` |
| `subject-search` | `--keyword` and `--subject-type movie\|book\|music` |
| `topic-detail`, `topic-replies` | `--topic-url` |
| `group-detail` | `--group-url` |
| `subject-detail`, `short-reviews`, `long-reviews` | `--subject-url` |
| `review-detail`, `review-comments` | `--review-url` |
| `review-replies` | `--review-url` and `--comment-id` |

Use `movie` for both films and TV series. Pass URLs from the matching search result to detail and review commands. General search returns recommendations separately as `recommended_items`; fetching more pages continues only the main `items` list.

### Heimao / 黑猫投诉 (heimao)

- `search --keyword "<keyword>"` returns complaint summaries, status, and detail links.
- `detail --url "<complaint_url>"` reads the complaint and processing timeline. Keep the original `sld` query parameter.

### Dewu / 得物 (dewu)

| Action | Inputs |
| --- | --- |
| `search` | `--keyword`, optional `--sort-type general\|hot\|time_descending` and `--content-type all\|video\|image` |
| `detail`, `comments` | Exactly one of `--post-id` or `--url`; `comments` also accepts `--sort-type default\|time_descending\|like_count_descending` |
| `replies` | `--post-id` and the top-level `--comment-id` |
| `user-info`, `user-posts` | Exactly one of `--user-id` or `--profile-url`; `user-posts` also accepts `--content-type all\|video` |

Use the complete share URL or share text for `--url`. For user commands, pass the numeric `author.user_id` as `--user-id` or use the complete homepage share link as `--profile-url`, including its `userId` query parameter. Continue search, comments, replies, and user posts with the same selectors and filters and the returned `--page-token`. Run `<platform> <action> --help` for the available options.

### SocialDataX Account (account)

#### `account balance`

```sh
npx -y socialdatax-skills@latest account balance --pretty
```

No command-specific parameters.

### SocialDataX API Docs (docs)

#### `docs search`

```sh
npx -y socialdatax-skills@latest docs search --query "<query>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--query` | no | string | default: "" |
| `--platform-id` | no | ,account,xhs,douyin,tiktok,kuaishou,bilibili,baidu-tieba,weibo,wechat,zhihu,instagram,x,youtube,toutiao,haokan,hongguo,dewu,heimao,douban,facebook,media_transcript,live_photos | default: "" |
| `--surface` | no | ,http | default: "" |
| `--limit` | no | integer | default: 20; minimum: 1; maximum: 50 |
| `--offset` | no | integer | default: 0; minimum: 0 |

#### `docs operation`

```sh
npx -y socialdatax-skills@latest docs operation --operation-id "<operation_id>" --pretty
```

| Flag | Required | Type / accepted values | Default / constraints |
| --- | --- | --- | --- |
| `--operation-id` | yes | string | — |

#### `docs openapi`

```sh
npx -y socialdatax-skills@latest docs openapi --pretty
```

No command-specific parameters.

Hongguo single-episode downloads use `hongguo download-media --video-id "<video_id>" --output-dir ./downloads` or `--url "<episode_share_url_or_text>"`. See [local video downloads](README.md#local-video-downloads) for FFmpeg, quality selection and billing. Bilibili and WeChat also use `download-media`; legacy `bilibili download` and `wechat decrypt-media` remain supported.
