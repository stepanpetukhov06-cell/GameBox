const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return salt + ':' + hash;
}

function verifyPassword(password, stored) {
    const [salt, hash] = stored.split(':');
    if (!salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

const demoProducts = [
    ['UNO', 'Карточные игры', 'Яркая карточная игра для друзей и семьи: избавьтесь от всех карт первым.', 'Классическая игра с простыми правилами. Игроки по очереди выкладывают карты подходящего цвета или числа, используют специальные карты и стараются первыми освободиться от всех карт на руках. Подходит для быстрых партий дома и в компании.', 790, '2–10', '15–30 мин', '7+', '/assets/uno.jpg'],
    ['Мафия', 'Для компании', 'Психологическая игра с тайными ролями, обсуждениями и неожиданными поворотами.', 'Участники получают скрытые роли мирных жителей и мафии. Днём они обсуждают подозрения и голосуют, ночью выполняют действия своих персонажей. Чтобы победить, понадобится наблюдательность, убедительность и умение читать других игроков.', 690, '6–16', '30 мин', '12+', '/assets/mafia.jpg'],
    ['Монополия', 'Стратегии', 'Классическая экономическая игра о недвижимости, сделках и управлении деньгами.', 'В классическом издании Hasbro вы покупаете участки, строите дома и отели, а также получаете арендную плату. Игрокам предстоит принимать финансовые решения и соперничать за влияние на игровом поле. Отличный выбор для семейного вечера.', 2990, '2–6', '60–120 мин', '8+', '/assets/monopoly.jpg'],
    ['Дженга', 'Семейные', 'Проверьте ловкость и выдержку, вынимая бруски из деревянной башни.', 'Игроки по очереди вытаскивают деревянный брусок из башни и помещают его наверх. С каждым ходом конструкция становится менее устойчивой. Побеждает тот, кто сумеет сохранить башню до хода соперника. Правила легко объяснить даже новичкам.', 1590, '1+', '10–20 мин', '6+', '/assets/jenga.jpg'],
    ['Имаджинариум', 'Для компании', 'Угадывайте ассоциации друзей по необычным иллюстрированным карточкам.', 'Игра на воображение и ассоциации. Ведущий описывает выбранную иллюстрацию, остальные участники подбирают собственные подходящие карты, а затем стараются угадать исходную. В базовом наборе авторские иллюстрации и фигурки крылатых слонов для подсчёта очков.', 2490, '4–7', 'от 30 мин', '12+', '/assets/imaginarium.jpg'],
    ['Каркассон', 'Стратегии', 'Создавайте средневековый ландшафт из плиток, строя города и дороги.', 'Игроки добавляют новые участки на общее игровое поле, размещают фигурки на дорогах, в городах и монастырях и получают очки за завершённые объекты. Каждый ход открывает новые возможности для тактических решений.', 2290, '2–5', '30–45 мин', '7+', '/assets/carcassonne.webp'],
    ['Шахматы', 'Классические', 'Классическая интеллектуальная игра для двух игроков.', 'Складной набор BOXO от SUCK UK для игры дома и в поездках. Развивайте фигуры, продумывайте комбинации, защищайте своего короля и стремитесь поставить мат противнику. Игра подходит для начинающих и опытных шахматистов.', 1690, '2', '15–60 мин', '6+', '/assets/chess.jpg'],
    ['Диксит', 'Для компании', 'Творческая игра на ассоциации с атмосферными иллюстрациями.', 'Каждый раунд один из игроков придумывает подсказку к своей карте. Остальные предлагают подходящие иллюстрации и голосуют за ту, которую считают загадочной картой ведущего. Игра развивает воображение и помогает лучше узнать друзей.', 2690, '3–8', '30 мин', '8+', '/assets/dixit.jpg']
];

const legacyProductImages = [
    ['https://www.meine-schulkiste.de/media/image/8e/25/82/Kartenspiel-UNO-Original_600x600.jpg', '2–10', '15–30 мин', '7+'],
    ['https://i-igrushki.ru/upload/iblock/93f/rvdcd60p7p2bi1z6xu5b9gsoh373n09r.jpg', '6–16', '30–60 мин', '12+'],
    ['https://image.smythstoys.com/original/800/desktop/159141.jpg', '2–6', '60–120 мин', '8+'],
    ['https://www.therange.co.uk/media/6/4/1658688795_12_8396.jpg', '1+', '10–20 мин', '6+'],
    ['https://storage.mrgeek.ru/rjKUAqvrkxj_EXyVDaSCuP_Hu6oNXVDCA599vJFP_14/fit/505/505/no/1/aHR0cHM6Ly9tcmdlZWsucnUvaW1hZ2VzL3Byb2R1Y3RfcGljdHVyZXNfbmV3LzEyMDAwLzEyOTAwLzEyOTA1L3Byb2R1Y3RfcGljdHVyZXMvb3JpZ2luYWwvMTI5MDUtMS5qcGc.jpg', '4–7', '30–45 мин', '12+'],
    ['https://hobbygames.ru/image/data/HobbyWorld/Karkasson/2022/carcassonne_2022_00.jpg', '2–5', '35–45 мин', '7+'],
    ['https://www.ymimports.com/cdn/shop/files/tournament-no_-6-staunton-chess-set-20_75-x-20_30-wegiel-2_1024x1024.jpg?v=1754783527', '2', '15–60 мин', '6+'],
    ['https://hobbygames.kz/image/cache/hobbygames_beta/data/Style_Jizny/Dixit_2021/Dixit-1024x1024-wm.jpg', '3–6', '30 мин', '8+']
];

function localizeCatalogImages(db) {
    const update = db.prepare(`UPDATE products
        SET image = ?,
            players = CASE WHEN players = ? THEN ? ELSE players END,
            duration = CASE WHEN duration = ? THEN ? ELSE duration END,
            age = CASE WHEN age = ? THEN ? ELSE age END
        WHERE image = ? AND name = ?`);
    db.exec('BEGIN');
    try {
        for (const [index, [oldImage, oldPlayers, oldDuration, oldAge]] of legacyProductImages.entries()) {
            const [name, , , , , players, duration, age, image] = demoProducts[index];
            update.run(image, oldPlayers, players, oldDuration, duration, oldAge, age, oldImage, name);
        }
        db.prepare("INSERT INTO settings (key, value) VALUES ('local_catalog_images', '1')").run();
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function openDatabase(filename = process.env.DB_PATH || path.join(__dirname, 'data', 'gamebox.sqlite')) {
    if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
    const db = new DatabaseSync(filename);
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('BEGIN IMMEDIATE');
    try {
        const columns = db.prepare('PRAGMA table_info(orders)').all();
        if (!columns.some(column => column.name === 'status')) {
            db.exec("ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'processing', 'completed', 'cancelled'))");
        }
        if (!columns.some(column => column.name === 'stock_reserved')) {
            db.exec('ALTER TABLE orders ADD COLUMN stock_reserved INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved IN (0, 1))');
        }
        if (!db.prepare('PRAGMA table_info(products)').all().some(column => column.name === 'stock')) {
            db.exec('ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 20 CHECK (stock >= 0)');
        }
        db.exec('COMMIT');
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!db.prepare("SELECT value FROM settings WHERE key='seeded'").get()) {
        db.exec('BEGIN');
        try {
            const adminEmail = process.env.ADMIN_EMAIL || 'admin@gamebox.local';
            const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
            db.prepare('INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Администратор', adminEmail.toLowerCase(), hashPassword(adminPassword), 'admin');
            const add = db.prepare('INSERT INTO products (name, category, short_description, description, price, players, duration, age, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
            for (const product of demoProducts) add.run(...product);
            db.prepare("INSERT INTO settings (key, value) VALUES ('seeded', '1')").run();
            db.exec('COMMIT');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
    }
    if (!db.prepare("SELECT value FROM settings WHERE key='local_catalog_images'").get()) localizeCatalogImages(db);
    return db;
}

module.exports = { openDatabase, hashPassword, verifyPassword };

