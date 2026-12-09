
/*
 * LITTLE WITCH AOV DONATE
 *
 * Thay URL bên dưới bằng URL Cloudflare Worker
 * sau khi deploy backend.
 */

const API_BASE = "https://YOUR-WORKER.workers.dev";

let selectedAmount = 10000;
let currentOrder = null;
let pollingTimer = null;


// FORMAT MONEY

function formatMoney(amount) {
    return Number(amount).toLocaleString("vi-VN") + "đ";
}


// SELECT AMOUNT

const amountButtons = document.querySelectorAll(".amount-option");
const customAmount = document.getElementById("custom-amount");
const selectedTotal = document.getElementById("selected-total");

function updateAmount(amount) {
    selectedAmount = Number(amount);

    selectedTotal.textContent = formatMoney(selectedAmount);

    amountButtons.forEach(button => {
        button.classList.toggle(
            "active",
            Number(button.dataset.amount) === selectedAmount
        );
    });
}

amountButtons.forEach(button => {
    button.addEventListener("click", () => {
        customAmount.value = "";

        updateAmount(button.dataset.amount);
    });
});

customAmount.addEventListener("input", () => {
    const amount = Number(customAmount.value);

    if (amount > 0) {
        selectedAmount = amount;
        selectedTotal.textContent = formatMoney(amount);

        amountButtons.forEach(button => {
            button.classList.remove("active");
        });
    }
});


// CREATE PAYMENT

document.getElementById("donate-button")
    .addEventListener("click", createPayment);

async function createPayment() {

    const button = document.getElementById("donate-button");

    const donorName =
        document.getElementById("donor-name").value.trim();

    const message =
        document.getElementById("donor-message").value.trim();

    const anonymous =
        document.getElementById("anonymous").checked;

    if (!Number.isInteger(selectedAmount) ||
        selectedAmount < 10000 ||
        selectedAmount > 50000000) {

        alert("Số tiền phải từ 10.000đ đến 50.000.000đ.");
        return;
    }

    if (!anonymous && !donorName) {
        alert("Vui lòng nhập tên hiển thị hoặc chọn ẩn danh.");
        return;
    }

    button.disabled = true;
    button.textContent = "ĐANG TẠO GIAO DỊCH...";

    try {

        const response = await fetch(`${API_BASE}/api/orders`, {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                amount: selectedAmount,
                donorName: anonymous ? "Ẩn danh" : donorName,
                message: message,
                anonymous: anonymous
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Không thể tạo giao dịch.");
        }

        currentOrder = data;

        document.getElementById("qr-image").src = data.qrUrl;

        document.getElementById("payment-amount")
            .textContent = formatMoney(data.amount);

        document.getElementById("transfer-code")
            .textContent = data.code;

        document.getElementById("payment-status")
            .textContent = "Đang chờ thanh toán...";

        document.getElementById("payment-status")
            .className = "status waiting";

        document.getElementById("payment-section")
            .classList.remove("hidden");

        document.getElementById("payment-section")
            .scrollIntoView({ behavior: "smooth" });

        startPolling(data.code);

    } catch (error) {

        alert(error.message);

    } finally {

        button.disabled = false;
        button.textContent = "TẠO MÃ THANH TOÁN ♥";

    }
}


// CHECK PAYMENT STATUS

function startPolling(code) {

    if (pollingTimer) {
        clearInterval(pollingTimer);
    }

    checkPayment(code);

    pollingTimer = setInterval(() => {
        checkPayment(code);
    }, 3000);
}

async function checkPayment(code) {

    try {

        const response = await fetch(
            `${API_BASE}/api/orders/${encodeURIComponent(code)}/status`
        );

        if (!response.ok) return;

        const data = await response.json();

        if (data.status === "paid") {

            clearInterval(pollingTimer);

            const status = document.getElementById("payment-status");

            status.textContent = "♥ THANH TOÁN THÀNH CÔNG!";

            status.className = "status success";

            loadStatistics();
            loadLeaderboard();
            loadRecent();

        }

    } catch (error) {

        console.error("Payment status error:", error);

    }
}


// COPY TRANSFER CODE

document.getElementById("copy-code")
    .addEventListener("click", async () => {

        if (!currentOrder) return;

        try {

            await navigator.clipboard.writeText(currentOrder.code);

            alert("Đã sao chép nội dung chuyển khoản!");

        } catch {

            alert("Không thể sao chép. Vui lòng copy thủ công.");

        }

    });


// LEADERBOARD

async function loadLeaderboard() {

    const container = document.getElementById("leaderboard-list");

    try {

        const response = await fetch(`${API_BASE}/api/leaderboard`);

        if (!response.ok) throw new Error("API error");

        const data = await response.json();

        if (!data.items.length) {

            container.innerHTML =
                '<p class="empty-state">Chưa có lượt donate nào.</p>';

            return;
        }

        container.replaceChildren();

        data.items.forEach((item, index) => {

            const row = document.createElement("div");

            row.className = "leader-row";

            const rank = document.createElement("span");
            rank.className = "leader-rank";
            rank.textContent = index + 1;

            const name = document.createElement("span");
            name.className = "leader-name";
            name.textContent = item.donor_name;

            const amount = document.createElement("strong");
            amount.className = "leader-amount";
            amount.textContent = formatMoney(item.total_amount);

            row.append(rank, name, amount);

            container.appendChild(row);

        });

    } catch (error) {

        container.textContent = "Không thể tải bảng xếp hạng.";

    }
}


// RECENT DONATIONS

async function loadRecent() {

    const container = document.getElementById("recent-list");

    try {

        const response = await fetch(`${API_BASE}/api/recent`);

        if (!response.ok) throw new Error("API error");

        const data = await response.json();

        if (!data.items.length) {

            container.textContent = "Chưa có lượt donate nào.";

            return;
        }

        container.replaceChildren();

        data.items.forEach(item => {

            const row = document.createElement("div");

            row.className = "recent-row";

            const info = document.createElement("div");

            const name = document.createElement("b");
            name.textContent = item.donor_name;

            const message = document.createElement("small");
            message.textContent = item.message || "Đã gửi sự ủng hộ ♥";

            info.append(name, message);

            const amount = document.createElement("strong");
            amount.textContent = formatMoney(item.amount);

            row.append(info, amount);

            container.appendChild(row);

        });

    } catch (error) {

        container.textContent = "Không thể tải lịch sử donate.";

    }
}


// STATISTICS

async function loadStatistics() {

    try {

        const response = await fetch(`${API_BASE}/api/leaderboard`);

        if (!response.ok) return;

        const data = await response.json();

        document.getElementById("total-donated")
            .textContent = formatMoney(data.totalAmount);

        document.getElementById("total-donations")
            .textContent = Number(data.totalDonations).toLocaleString("vi-VN");

        document.getElementById("total-donors")
            .textContent = Number(data.totalDonors).toLocaleString("vi-VN");

    } catch (error) {

        console.error(error);

    }

}


// INITIALIZE

loadStatistics();
loadLeaderboard();
loadRecent();
