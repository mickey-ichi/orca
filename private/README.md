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
