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

`.github/workflows/tailnet-build.yml` chạy mỗi ngày: lấy bản phát hành mới nhất, ghép vào nhánh, build. Trùng dòng với phần mình sửa thì dừng và mở issue. Có địa chỉ server lạ thì build dừng.

Ghép tay: `node private/sync-upstream.mjs v1.4.330`

Sửa lõi thì commit thẳng vào nhánh này, mỗi việc một commit, ít dòng nhất có thể.

Một số test gốc về thống kê, đăng nhập Orca và `127.0.0.1` sẽ hỏng ở đây. Đó là những phần cố ý tắt.
