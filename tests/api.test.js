const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

test('GameBox: каталог, регистрация, сессии, корзина, отзывы, роли и CRUD', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gamebox-test-'));
    const databasePath = path.join(dir, 'test.sqlite');
    const legacy = new DatabaseSync(databasePath);
    const schema = await fs.readFile(path.join(__dirname, '..', 'schema.sql'), 'utf8');
    legacy.exec(schema.replace(/^    (?:status TEXT|stock INTEGER|stock_reserved INTEGER).*\r?\n/gm, ''));
    legacy.prepare('INSERT INTO orders (customer_name, customer_email, total) VALUES (?, ?, ?)').run('Прежний заказ', 'old@example.com', 500);
    legacy.close();
    const child = spawn(process.execPath, ['server.js'], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, HOST: '127.0.0.1', PORT: '0', DB_PATH: path.join(dir, 'test.sqlite'), ADMIN_EMAIL: 'admin@gamebox.local', ADMIN_PASSWORD: 'Admin123!' },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    t.after(async () => {
        child.kill();
        await new Promise(resolve => child.once('close', resolve));
        await fs.rm(dir, { recursive: true, force: true });
    });
    const base = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Сервер не запустился')), 10000);
        child.stdout.on('data', chunk => {
            const match = String(chunk).match(/http:\/\/127\.0\.0\.1:(\d+)/);
            if (match) { clearTimeout(timer); resolve(match[0]); }
        });
        child.on('error', reject);
        child.on('exit', code => reject(new Error('Сервер остановлен: ' + code)));
    });
    function client() {
        let cookie = '';
        return async (url, method = 'GET', data, status = 200) => {
            const response = await fetch(base + '/api' + url, {
                method,
                headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}) },
                body: data !== undefined ? JSON.stringify(data) : undefined
            });
            const setCookie = response.headers.get('set-cookie');
            if (setCookie) cookie = setCookie.split(';')[0];
            const payload = await response.json();
            assert.equal(response.status, status, JSON.stringify(payload));
            return payload;
        };
    }

    const visitor = client();
    assert.equal((await visitor('/me')).user, null);
    const { products } = await visitor('/products');
    assert.equal(products.length, 8);
    assert.deepEqual(products.map(p => p.name), ['UNO', 'Мафия', 'Монополия', 'Дженга', 'Имаджинариум', 'Каркассон', 'Шахматы', 'Диксит']);
    assert.ok((await visitor('/products/' + products[0].id)).product.description.length > 10);
    assert.equal(new Set(products.map(product => product.image)).size, products.length);
    for (const product of products) {
        assert.match(product.image, /^\/assets\//);
        const photo = await fetch(base + product.image);
        assert.equal(photo.status, 200);
        assert.match(photo.headers.get('content-type'), /^image\//);
        assert.ok((await photo.arrayBuffer()).byteLength > 0);
    }
    assert.equal((await fetch(base + '/')).status, 200);
    await visitor('/cart', 'GET', undefined, 401);
    await visitor('/admin/products', 'POST', {}, 401);
    await visitor('/register', 'POST', { name: 'Тест', email: 'test@example.com', password: 'Test1234', captcha: 10 }, 400);
    const id = products[0].id;
    const price = products[0].price;
    assert.equal((await visitor('/guest-cart')).count, 0);
    assert.equal((await visitor('/guest-cart', 'POST', { product_id: id })).total, price);
    assert.equal((await visitor('/guest-cart/' + id, 'PUT', { quantity: 2 })).total, price * 2);
    assert.equal((await client()('/guest-cart')).count, 0);

    let challenge = await visitor('/captcha');
    let solution = challenge.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
    await visitor('/register', 'POST', { name: 'Тест', email: 'test@example.com', password: 'Test1234', captcha: solution + 1 }, 400);
    challenge = await visitor('/captcha');
    solution = challenge.question.match(/\d+/g).map(Number).reduce((a, b) => a + b);
    const registration = await visitor('/register', 'POST', { name: 'Тест', email: 'test@example.com', password: 'Test1234', captcha: solution, role: 'admin' }, 201);
    assert.equal(registration.user.role, 'user');
    assert.equal((await visitor('/me')).user.email, 'test@example.com');
    await visitor('/admin/products', 'POST', {}, 403);
    assert.equal((await visitor('/cart')).count, 2);
    assert.equal((await visitor('/cart/' + id, 'DELETE')).total, 0);
    assert.equal((await visitor('/cart', 'POST', { product_id: id, quantity: 1 })).total, price);
    assert.equal((await visitor('/cart', 'POST', { product_id: id, quantity: 2 })).count, 3);
    assert.equal((await visitor('/cart/' + id, 'PUT', { quantity: 4 })).total, price * 4);
    assert.equal((await visitor('/cart/' + id, 'DELETE')).total, 0);
    await visitor('/products/' + id + '/reviews', 'POST', { rating: 5, comment: 'Отличная игра!' }, 403);
    await visitor('/logout', 'POST');
    assert.equal((await visitor('/me')).user, null);
    await visitor('/login', 'POST', { email: 'test@example.com', password: 'wrong' }, 401);
    assert.equal((await visitor('/login', 'POST', { email: 'test@example.com', password: 'Test1234' })).user.role, 'user');
    await visitor('/cart', 'POST', { product_id: id, quantity: 2 });
    await visitor('/logout', 'POST');
    await visitor('/login', 'POST', { email: 'test@example.com', password: 'Test1234' });
    assert.equal((await visitor('/cart')).count, 2);

    const admin = client();
    assert.equal((await admin('/login', 'POST', { email: 'admin@gamebox.local', password: 'Admin123!' })).user.role, 'admin');
    const newProduct = { name: 'Тестовая игра', category: 'Семейные', short_description: 'Краткое описание тестовой игры', description: 'Подробное описание новой настольной игры', price: 600, players: '2–4', duration: '20 мин', age: '6+', image: '' };
    const created = (await admin('/admin/products', 'POST', newProduct, 201)).product;
    assert.equal((await admin('/products')).products.length, 9);
    await visitor('/cart', 'POST', { product_id: created.id }, 409);
    const edited = (await admin('/admin/products/' + created.id, 'PUT', { ...newProduct, price: 850, stock: 2, previous_stock: 0 })).product;
    assert.equal(edited.price, 850);
    assert.equal(edited.stock, 2);
    await admin('/admin/products/' + created.id, 'PUT', { ...newProduct, stock: 5, previous_stock: 0 }, 409);
    await visitor('/cart', 'POST', { product_id: created.id, quantity: 2 });
    await visitor('/cart', 'POST', { product_id: created.id }, 409);
    await visitor('/products/' + created.id + '/reviews', 'POST', { rating: 5, comment: 'Хорошо' }, 403);
    await admin('/admin/products/' + created.id, 'DELETE');
    assert.equal((await visitor('/cart')).items.some(p => p.id === created.id), false);
    await visitor('/products/' + created.id, 'GET', undefined, 404);
    assert.equal((await admin('/products')).products.length, 8);

    const buyer = client();
    const orderData = { name: 'Тест', email: 'buyer@example.com', total: price };
    await buyer('/orders', 'POST', orderData, 409);
    await buyer('/guest-cart', 'POST', { product_id: id }, 200);
    await buyer('/orders', 'POST', { ...orderData, total: price + 1 }, 409);
    assert.equal((await buyer('/guest-cart')).count, 1);
    const { order } = await buyer('/orders', 'POST', orderData, 201);
    assert.equal(order.total, price);
    assert.equal((await buyer('/guest-cart')).count, 0);
    await buyer('/orders', 'POST', orderData, 409);
    await buyer('/orders', 'GET', undefined, 401);
    await buyer('/admin/orders', 'GET', undefined, 401);
    await visitor('/admin/orders', 'GET', undefined, 403);
    const { order: accountOrder } = await visitor('/orders', 'POST', { ...orderData, total: price * 2 }, 201);
    const mine = (await visitor('/orders')).orders;
    assert.deepEqual(mine.map(order => order.id), [accountOrder.id]);
    assert.deepEqual(mine[0].items, [{ name: 'UNO', quantity: 2, price }]);
    assert.equal(mine[0].status, 'new');
    assert.equal(mine[0].bonus_points, 0);
    assert.equal((await admin('/products/' + id)).product.stock, 17);
    assert.equal((await admin('/orders')).orders.length, 0);
    const { orders } = await admin('/admin/orders');
    assert.equal(orders[0].account_email, 'test@example.com');
    assert.equal(orders[0].customer_email, 'buyer@example.com');
    assert.equal(orders.find(entry => entry.id === order.id).user_id, null);
    assert.equal(orders.find(entry => entry.customer_email === 'old@example.com').status, 'new');
    const statusPath = '/admin/orders/' + accountOrder.id + '/status';
    await visitor(statusPath, 'PATCH', { status: 'processing', previousStatus: 'new' }, 403);
    await admin(statusPath, 'PATCH', { status: 'completed', previousStatus: 'new' }, 409);
    await admin(statusPath, 'PATCH', { status: 'processing', previousStatus: 'new' });
    await admin(statusPath, 'PATCH', { status: 'cancelled', previousStatus: 'new' }, 409);
    assert.equal((await visitor('/orders')).orders[0].status, 'processing');
    assert.equal((await visitor('/products/' + id)).can_review, false);
    await admin(statusPath, 'PATCH', { status: 'completed', previousStatus: 'processing' });
    const history = await visitor('/orders');
    assert.equal(history.orders[0].status, 'completed');
    assert.equal(history.bonus_points, Math.floor(price * 2 / 20));
    assert.equal((await visitor('/products/' + id)).can_review, true);
    assert.equal((await admin('/products/' + id)).can_review, false);
    await visitor('/products/' + id + '/reviews', 'POST', { rating: 5, comment: 'Отличная игра!' }, 201);
    await visitor('/products/' + id + '/reviews', 'POST', { rating: 4, comment: 'Обновлённый отзыв.' }, 201);
    const page = await visitor('/products/' + id);
    assert.equal(page.reviews.length, 1);
    assert.equal(page.product.rating, 4);
    const guestStatus = '/admin/orders/' + order.id + '/status';
    await admin(guestStatus, 'PATCH', { status: 'cancelled', previousStatus: 'new' });
    await admin(guestStatus, 'PATCH', { status: 'cancelled', previousStatus: 'new' });
    assert.equal((await admin('/products/' + id)).product.stock, 18);
    const legacyOrder = orders.find(entry => entry.customer_email === 'old@example.com');
    await admin('/admin/orders/' + legacyOrder.id + '/status', 'PATCH', { status: 'cancelled', previousStatus: 'new' });
    assert.equal((await admin('/products/' + id)).product.stock, 18);

    const db = new DatabaseSync(path.join(dir, 'test.sqlite'), { readOnly: true });
    try {
        assert.equal(db.prepare('SELECT total FROM orders WHERE id=?').get(order.id).total, price);
        assert.equal(db.prepare('SELECT name FROM order_items WHERE order_id=?').get(order.id).name, 'UNO');
    } finally { db.close(); }
});
