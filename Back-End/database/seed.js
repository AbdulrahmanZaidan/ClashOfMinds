/**
 * Load sections, categories and questions from database/seed-data into MySQL.
 *
 *   npm run seed            insert what is missing (safe to run on every deploy)
 *   npm run seed -- --sync  also update text/images of questions that already exist
 *
 * Matching: sections by slug, categories by (section, name_en),
 * questions by (category, question_en). Nothing is ever deleted, so questions
 * added from the dashboard are kept.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config();
const { sslOptions } = require('../src/config/dbSsl');

const DATA_DIR = path.join(__dirname, 'seed-data');
const DIFFICULTY = { 200: 'easy', 400: 'medium', 600: 'hard' };
const sync = process.argv.includes('--sync');

function connectionConfig() {
  const url = process.env.MYSQL_URL || process.env.MYSQL_PUBLIC_URL;
  if (url) return { uri: url, charset: 'utf8mb4', ...sslOptions(url) };
  return {
    host: process.env.DB_HOST || process.env.MYSQLHOST || 'localhost',
    port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
    user: process.env.DB_USER || process.env.MYSQLUSER || 'root',
    password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || '',
    database: process.env.DB_NAME || process.env.MYSQLDATABASE || 'clash_of_minds',
    charset: 'utf8mb4',
    ...sslOptions(process.env.DB_HOST || process.env.MYSQLHOST),
  };
}

function loadData() {
  const manifest = JSON.parse(fs.readFileSync(path.join(DATA_DIR, '_manifest.json'), 'utf8'));
  const order = new Map(manifest.categories.map((c, i) => [c.slug, i]));
  const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json') && !f.startsWith('_'));
  const categories = files
    .map(f => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')))
    .sort((a, b) => (order.get(a.slug) ?? 999) - (order.get(b.slug) ?? 999));
  return { sections: manifest.sections, categories };
}

async function seed() {
  const { sections, categories } = loadData();
  const conn = await mysql.createConnection(connectionConfig());
  const stats = { sections: 0, categories: 0, questions: 0, updated: 0 };

  try {
    for (const s of sections) {
      const [res] = await conn.query(
        'INSERT IGNORE INTO sections (name_ar, name_en, slug, display_order) VALUES (?, ?, ?, ?)',
        [s.name_ar, s.name_en, s.slug, s.order || 0]
      );
      if (res.affectedRows === 1) stats.sections++;
    }

    for (const cat of categories) {
      const [rows] = await conn.query(
        'SELECT id FROM categories WHERE section = ? AND name_en = ? LIMIT 1',
        [cat.section, cat.name_en]
      );
      let categoryId;
      if (rows.length) {
        categoryId = rows[0].id;
        if (sync) {
          await conn.query(
            `UPDATE categories SET name_ar = ?, description_ar = ?, description_en = ?, image_url = ?, question_count = ? WHERE id = ?`,
            [cat.name_ar, cat.description_ar, cat.description_en, cat.image || null, cat.questions.length, categoryId]
          );
        }
      } else {
        const [res] = await conn.query(
          `INSERT INTO categories (name_ar, name_en, description_ar, description_en, section, image_url, question_count)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [cat.name_ar, cat.name_en, cat.description_ar, cat.description_en, cat.section, cat.image || null, cat.questions.length]
        );
        categoryId = res.insertId;
        stats.categories++;
      }

      const [existing] = await conn.query('SELECT id, question_en FROM questions WHERE category_id = ?', [categoryId]);
      const byText = new Map(existing.map(r => [r.question_en.trim().toLowerCase(), r.id]));

      const toInsert = [];
      for (const q of cat.questions) {
        const values = [
          q.q_ar, q.q_en, q.a_ar, q.a_en, q.points, DIFFICULTY[q.points] || 'easy',
          q.q_image || null, q.a_image || null,
        ];
        const id = byText.get(q.q_en.trim().toLowerCase());
        if (id) {
          if (sync) {
            await conn.query(
              `UPDATE questions SET question_ar = ?, question_en = ?, answer_ar = ?, answer_en = ?, points = ?,
               difficulty = ?, image_url = ?, answer_image_url = ? WHERE id = ?`,
              [...values, id]
            );
            stats.updated++;
          }
        } else {
          toInsert.push([categoryId, ...values]);
        }
      }

      if (toInsert.length) {
        await conn.query(
          `INSERT INTO questions (category_id, question_ar, question_en, answer_ar, answer_en, points, difficulty, image_url, answer_image_url)
           VALUES ?`,
          [toInsert]
        );
        stats.questions += toInsert.length;
      }
    }

    console.log(`🌱 Seed done: +${stats.sections} sections, +${stats.categories} categories, +${stats.questions} questions` +
      (sync ? `, ${stats.updated} questions updated` : '') +
      ` (${categories.length} categories in seed-data).`);
  } finally {
    await conn.end();
  }
}

module.exports = { seed };

if (require.main === module) {
  seed().catch(err => {
    console.error('❌ SEED ERROR:', err);
    process.exit(1);
  });
}
