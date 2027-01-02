# Orca bản riêng, chỉ chạy qua Tailscale

Nhánh `private-tailnet` là Orca chính thức cộng phần sửa dưới đây. Repo này công khai: không để dữ liệu khách, khoá hay code Workspace ở đây.

## Khác gì bản gốc

| Phần | Bản này | Ở đâu |
|---|---|---|
| Server của Orca | Mọi địa chỉ dịch vụ đổi thành tên không tồn tại | `cut-orca-servers.mjs`, chạy lúc build |
| Tài khoản Orca, Relay | Không cấu hình, không đăng nhập được | `profile-cloud-auth-config.ts` |
| Cổng cho điện thoại | Chỉ mở ở địa chỉ Tailscale, không mở trên Wi-Fi | `tailnet-bind-host.ts`, `websocket-listener.ts` |
| Thống kê | Luôn tắt | `telemetry/consent.ts` |
| Tự cập nhật | Tắt trong app | `updater-setup.ts` |
| Quyền agent | Mặc định Auto như Claude Lanes: việc an toàn tự làm, việc rủi ro thì chặn hoặc hỏi. Chat của agent không có Auto thì hỏi từng bước | `default-global-settings.ts`, `default-native-chat-settings.ts` |

Không có thông báo đẩy khi app điện thoại đóng. Link tài liệu, tải về của Orca vẫn mở được nếu bấm vào. App vẫn gọi GitHub (danh sách plugin, phiên bản CLI của agent) và dịch vụ AI bạn dùng.

## Màn Workspace

App mở lên là màn Workspace: một trang do máy chủ riêng trên máy này phục vụ ở `http://127.0.0.1:4870`. Code của trang và máy chủ không nằm ở repo này.

- Trang chạy trong khung cách ly: không preload, không `window.api`, không quyền máy ảnh hay thông báo, chỉ mở đúng địa chỉ trên. Link khác mở bằng trình duyệt.
- App chỉ nạp trang khi `/api/hello` trả lời đúng là Workspace. Cổng bị chương trình khác giữ thì app nói rõ, không nạp.
- Máy chủ chưa chạy thì app bật theo `~/Library/Application Support/Workspace/launch.json`, và tắt khi thoát. Máy chủ đã chạy sẵn thì app dùng luôn và không tắt.
- Mỗi lần bật máy chủ, app tạo một mã gửi mới, đưa qua stdin và tự gắn vào yêu cầu `/api/` của đúng khung này. Mã không nằm trong file, biến môi trường, lệnh chạy hay trang. Máy chủ app không tự bật thì không có mã, nên chỉ xem được.
- Trang sang agent bằng link `workspace-app://agent?worktree=…&pane=…`. App chặn link này lại và chỉ nhận đúng dạng đó.
- Phím của Orca vẫn chạy khi con trỏ ở trong trang, trừ ⌘B và ⌘L: hai phím đó đóng mở cột của trang.

Mọi thứ mình thêm vào giao diện mang ký hiệu ✦ màu tím (`OursMark.tsx`): nút trên thanh bên trái, và nhãn "✦ Mình thêm" ở tiêu đề màn. Thêm màn mới thì gắn ký hiệu này.

Code mới nằm ở `src/main/workspace-home/`, `src/renderer/src/workspace-home/`, `src/shared/private-build/workspace-home.ts`. File lõi đã đụng, mỗi file vài dòng:

| File lõi | Sửa gì |
|---|---|
| `src/shared/ui-chrome/top-level-view.ts`, `ui-chrome-types.ts` | Thêm màn `workspace-home` |
| `src/shared/rpc-contract/client-ui/client-ui-params.ts` | Nhận tên màn mới |
| `src/main/window/security/main-window-webview-security.ts` | Cho đúng một khung Workspace vào, khoá nó lại |
| `src/main/window/window-title-status.ts` | Tên cửa sổ là Workspace |
| `src/renderer/src/app-shell/AppWorkspaceShell.tsx` | Chỗ đặt màn |
| `app-shell/chrome/TitlebarLeftControls.tsx` | Tên app trên thanh tiêu đề |
| `app-shell/chrome/titlebar-worktree-history-controls.ts` | Nút lùi, tới tính cả màn mới |
| `components/app-rail/AppRail.tsx`, `AppRailButton.tsx` | Nút trên cùng, mục thứ hai tên "Agents" |
| `components/app-rail/app-rail-layout.ts`, `app-rail-navigation.ts` | Ẩn danh sách bên trái, đánh dấu đúng nút |
| `lib/workspace/activation/worktree-nav-view-history-replay.ts` | Lùi, tới mở lại được màn |
| `store/slices/right-sidebar/right-sidebar-visibility.ts` | Ẩn cột phải |
| `store/slices/ui/ui-slice-contract-core.ts`, `ui-slice-view-actions.ts` | Mở, đóng màn |
| `store/slices/ui/ui-slice-hydration-actions.ts` | Mở app là vào màn này |
| `store/slices/ui/workspace-navigation-history.ts` | Ghi màn vào lịch sử |

Ghép bản mới mà trùng dòng thì giữ bản của Orca rồi đặt lại mấy dòng trên. Chạy `src/main/workspace-home` và `src/main/window` trong bộ test là biết còn đủ không.

## Tên và icon

`private/name-the-app.sh` chạy sau khi đóng gói: tên hiện là Workspace, icon lấy từ `private/icon/`. Mã app (`com.stablyai.orca`), tên bên trong, file chạy, thư mục dữ liệu và lệnh `orca` giữ nguyên, nên dữ liệu cũ còn nguyên và plugin, CLI vẫn tìm thấy app.

App ký tại máy, mỗi lần build là một chữ ký mới, nên macOS có thể hỏi lại quyền Accessibility, Screen Recording hay thư mục.

Tắt Tailscale thì không ghép được điện thoại. Sau khi đã ghép, cổng này không nhận `127.0.0.1` nữa.

## Lên bản mới

1. Mỗi ngày `tailnet-update.yml` tìm bản Orca mới nhất **đã ra đủ 3 ngày**.
2. `check-security.mjs` đọc bản đó mà không chạy gì trong nó: thư viện bị báo mã độc hoặc có lỗ hổng, lệnh chạy lúc cài, địa chỉ mạng mới, file nhị phân, ký tự ẩn, code đọc khoá, nới lỏng bảo vệ.
3. Có dấu hiệu phải dừng, hoặc trùng dòng với phần mình sửa: mở issue, không ghép.
4. Còn lại: mở một PR kèm báo cáo. **Bấm Merge mới ghép.**

## Build trên máy

`git pull` rồi chạy `private/build-local.sh`. Cần Node 24, Command Line Tools và 10 GB trống, không cần Xcode.

- Script của Orca chạy trong vùng cách ly của macOS: không đọc được thư mục cá nhân, khoá, đăng nhập Claude hay project khác, chỉ ghi được vào `~/Library/Caches/orca-tailnet-build`. Nó vẫn có mạng để tải thư viện.
- Rust và pnpm cũng nằm trong thư mục đó. Xoá thư mục là sạch.
- Từ chối bản không có báo cáo đạt trong `private/security/`.
- Kết quả ở `~/Library/Caches/orca-tailnet-build/app`, không tự cài.

Dự phòng: workflow "Tailnet build" trên GitHub, bấm chạy tay.

Làm tay: `node private/sync-upstream.mjs v1.4.330`. Chạy với số phiên bản thì bỏ qua hạn 3 ngày, còn bước kiểm vẫn có.

Sửa lõi thì commit thẳng vào nhánh này, mỗi việc một commit, ít dòng nhất có thể.

Một số test gốc về thống kê, đăng nhập Orca và `127.0.0.1` sẽ hỏng ở đây. Đó là những phần cố ý tắt.
