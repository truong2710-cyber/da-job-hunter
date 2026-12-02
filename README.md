# DA Job Hunter

Trang tổng hợp việc làm Data Analyst / BI / Data Engineer tại Việt Nam, tự cập nhật 2 lần/ngày (7:00 và 17:00 giờ VN).

- **Nguồn**: VietnamWorks, LinkedIn, TopDev, Vieclam24h, Glints, CareerViet (TopCV, ITviec, Indeed, JobsGO chặn bot; Vieclam24h chặn IP của GitHub Actions → có nút tìm nhanh trong tab *Công cụ*).
- **Chấm điểm** (0–100) theo độ khớp vai trò, kỹ năng, ngành ngân hàng/tài chính, địa điểm, cấp bậc – cấu hình tại `scraper/profile.json`.
- **Job hết hạn**: tự loại khi quá hạn nộp, tin bị gỡ (404/410) hoặc quá 3 ngày không còn xuất hiện; lưu lý do ở `site/data/closed.json` và báo ⛔ trong bảng theo dõi.
- **Theo dõi ứng tuyển** (kanban), thư xin việc tự động, phân tích kỹ năng thị trường, chuẩn bị phỏng vấn. Dữ liệu cá nhân chỉ lưu trong trình duyệt (localStorage).

Chạy tay: `python3 scraper/scrape.py` rồi mở `site/index.html` qua một web server tĩnh. Cập nhật ngay trên GitHub: tab *Actions* → *Update jobs & deploy* → *Run workflow*.
