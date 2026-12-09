
const json = (data, status = 200, origin = "*") => {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Cache-Control": "no-store"
        }
    });
};

function getOrigin(request, env) {
    return env.FRONTEND_ORIGIN || "*";
}

function success() {
    return Response.json({ success: true });
}

function generateCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(6));

    const random = Array.from(bytes)
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();

    return "LWA" + random;
}

function cleanText(value, maxLength) {
    return String(value || "")
        .replace(/[<>]/g, "")
        .trim()
        .slice(0, maxLength);
}


// HMAC-SHA256 VERIFICATION

function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;

    let result = 0;

    for (let i = 0; i < a.length; i++) {
        result |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }

    return result === 0;
}

async function verifySignature(request, rawBody, secret) {

    const signature =
        request.headers.get("X-SePay-Signature") || "";

    const timestamp =
        request.headers.get("X-SePay-Timestamp") || "";

    if (!secret || !signature || !timestamp) {
        return false;
    }

    const time = Number(timestamp);

    if (!Number.isInteger(time)) return false;

    if (Math.abs(Date.now() / 1000 - time) > 300) {
        return false;
    }

    const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        {
            name: "HMAC",
            hash: "SHA-256"
        },
        false,
        ["sign"]
    );

    const message = `${timestamp}.${rawBody}`;

    const signed = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(message)
    );

    const hash = Array.from(new Uint8Array(signed))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");

    return constantTimeEqual(
        signature.toLowerCase(),
        `sha256=${hash}`
    );
}


// CREATE ORDER

async function createOrder(request, env, origin) {

    let body;

    try {
        body = await request.json();
    } catch {
        return json({ error: "Dữ liệu không hợp lệ." }, 400, origin);
    }

    const amount = Number(body.amount);

    if (
        !Number.isSafeInteger(amount) ||
        amount < 10000 ||
        amount > 50000000
    ) {
        return json({ error: "Số tiền không hợp lệ." }, 400, origin);
    }

    if (!env.BANK_ACCOUNT) {
        return json({
            error: "Chưa cấu hình tài khoản ngân hàng."
        }, 500, origin);
    }

    const anonymous = body.anonymous === true;

    const donorName = anonymous
        ? "Ẩn danh"
        : cleanText(body.donorName, 40);

    if (!donorName) {
        return json({ error: "Vui lòng nhập tên donate." }, 400, origin);
    }

    const message = cleanText(body.message, 200);

    const code = generateCode();

    await env.DB.prepare(`
        INSERT INTO orders (
            code,
            amount,
            donor_name,
            message,
            anonymous,
            status
        )
        VALUES (?, ?, ?, ?, ?, 'pending')
    `).bind(
        code,
        amount,
        donorName,
        message,
        anonymous ? 1 : 0
    ).run();

    // Vietcombank: VCB
    const qr = new URL("https://vietqr.app/img");

    qr.searchParams.set("acc", env.BANK_ACCOUNT);
    qr.searchParams.set("bank", "VCB");
    qr.searchParams.set("amount", String(amount));
    qr.searchParams.set("des", code);

    return json({
        success: true,
        code,
        amount,
        qrUrl: qr.toString()
    }, 201, origin);
}


// CHECK ORDER STATUS

async function checkOrder(code, env, origin) {

    const order = await env.DB.prepare(`
        SELECT code, amount, status, created_at, paid_at
        FROM orders
        WHERE code = ?
    `).bind(code.toUpperCase()).first();

    if (!order) {
        return json({ error: "Không tìm thấy giao dịch." }, 404, origin);
    }

    return json({
        code: order.code,
        amount: order.amount,
        status: order.status,
        createdAt: order.created_at,
        paidAt: order.paid_at
    }, 200, origin);
}


// LEADERBOARD

async function leaderboard(env, origin) {

    const stats = await env.DB.prepare(`
        SELECT
            COALESCE(SUM(amount), 0) AS totalAmount,
            COUNT(*) AS totalDonations,
            COUNT(DISTINCT LOWER(donor_name)) AS totalDonors
        FROM donations
    `).first();

    const items = await env.DB.prepare(`
        SELECT
            MIN(donor_name) AS donor_name,
            SUM(amount) AS total_amount,
            COUNT(*) AS donation_count
        FROM donations
        GROUP BY LOWER(donor_name)
        ORDER BY total_amount DESC, donation_count DESC
        LIMIT 10
    `).all();

    return json({
        totalAmount: stats.totalAmount,
        totalDonations: stats.totalDonations,
        totalDonors: stats.totalDonors,
        items: items.results
    }, 200, origin);
}


// RECENT DONATIONS

async function recent(env, origin) {

    const result = await env.DB.prepare(`
        SELECT
            donor_name,
            amount,
            message,
            paid_at
        FROM donations
        ORDER BY paid_at DESC
        LIMIT 10
    `).all();

    return json({
        items: result.results
    }, 200, origin);
}


// SEPAY WEBHOOK

async function sepayWebhook(request, env) {

    const rawBody = await request.text();

    const valid = await verifySignature(
        request,
        rawBody,
        env.SEPAY_WEBHOOK_SECRET
    );

    if (!valid) {
        return Response.json({
            success: false,
            error: "Invalid signature"
        }, { status: 401 });
    }

    let payload;

    try {
        payload = JSON.parse(rawBody);
    } catch {
        return Response.json({
            success: false
        }, { status: 400 });
    }

    // Chỉ nhận tiền vào

    if (payload.transferType !== "in") {
        return success();
    }

    // Kiểm tra tài khoản nhận

    if (
        String(payload.accountNumber || "").trim() !==
        String(env.BANK_ACCOUNT || "").trim()
    ) {
        return success();
    }

    const transactionId = Number(payload.id);
    const amount = Number(payload.transferAmount);

    if (
        !Number.isSafeInteger(transactionId) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {
        return Response.json({
            success: false
        }, { status: 400 });
    }

    // Lấy mã thanh toán

    const content = String(payload.content || "");

    const extractedCode = content.match(/\bLWA[A-F0-9]{12}\b/i);

    const code = String(
        payload.code || (extractedCode ? extractedCode[0] : "")
    ).trim().toUpperCase();

    if (!/^LWA[A-F0-9]{12}$/.test(code)) {
        return success();
    }

    // Lưu giao dịch và cập nhật đơn hàng.
    // D1 batch thực thi các câu lệnh trong một transaction.

    try {

        await env.DB.batch([

            // Chống trùng transaction ID

            env.DB.prepare(`
                INSERT OR IGNORE INTO bank_transactions (
                    transaction_id,
                    payload
                )
                VALUES (?, ?)
            `).bind(
                transactionId,
                rawBody
            ),

            // Chỉ đánh dấu paid nếu đúng mã và đúng số tiền

            env.DB.prepare(`
                UPDATE orders
                SET
                    status = 'paid',
                    transaction_id = ?,
                    paid_at = CURRENT_TIMESTAMP
                WHERE
                    code = ?
                    AND amount = ?
                    AND status = 'pending'
            `).bind(
                transactionId,
                code,
                amount
            ),

            // Ghi nhận donation đúng một lần

            env.DB.prepare(`
                INSERT OR IGNORE INTO donations (
                    order_code,
                    donor_name,
                    amount,
                    message,
                    paid_at
                )
                SELECT
                    code,
                    donor_name,
                    amount,
                    message,
                    paid_at
                FROM orders
                WHERE
                    code = ?
                    AND status = 'paid'
                    AND transaction_id = ?
            `).bind(
                code,
                transactionId
            )

        ]);

    } catch (error) {

        console.error("SePay processing error:", error);

        return Response.json({
            success: false
        }, { status: 500 });

    }

    return success();
}


// MAIN ROUTER

export default {

    async fetch(request, env) {

        const origin = getOrigin(request, env);

        const requestOrigin = request.headers.get("Origin");

        if (
            requestOrigin &&
            env.FRONTEND_ORIGIN &&
            requestOrigin !== env.FRONTEND_ORIGIN
        ) {
            return json({ error: "Origin not allowed." }, 403, origin);
        }

        if (request.method === "OPTIONS") {

            return new Response(null, {
                status: 204,
                headers: {
                    "Access-Control-Allow-Origin": origin,
                    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type",
                    "Access-Control-Max-Age": "86400"
                }
            });

        }

        const url = new URL(request.url);
        const path = url.pathname;

        try {

            if (
                request.method === "POST" &&
                path === "/api/orders"
            ) {
                return await createOrder(request, env, origin);
            }

            if (
                request.method === "GET" &&
                path.startsWith("/api/orders/") &&
                path.endsWith("/status")
            ) {
                const code = path.split("/")[3];

                return await checkOrder(code, env, origin);
            }

            if (
                request.method === "GET" &&
                path === "/api/leaderboard"
            ) {
                return await leaderboard(env, origin);
            }

            if (
                request.method === "GET" &&
                path === "/api/recent"
            ) {
                return await recent(env, origin);
            }

            if (
                request.method === "POST" &&
                path === "/webhook/sepay"
            ) {
                return await sepayWebhook(request, env);
            }

            return json({
                error: "API endpoint not found."
            }, 404, origin);

        } catch (error) {

            console.error(error);

            return json({
                error: "Server error."
            }, 500, origin);

        }

    }

};
