const mysql = require('mysql2/promise');
require('dotenv').config();
const { sslOptions } = require('./dbSsl');

const poolOptions = {
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  charset: 'utf8mb4'
};

// Same variables as database/init.js: Railway-style MYSQL_URL / MYSQLHOST… or DB_*.
const dbUrl = process.env.MYSQL_URL || process.env.MYSQL_PUBLIC_URL;
const dbConfig = dbUrl
  ? { uri: dbUrl, ...poolOptions, ...sslOptions(dbUrl) }
  : {
      host: process.env.DB_HOST || process.env.MYSQLHOST || 'localhost',
      port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 3306),
      user: process.env.DB_USER || process.env.MYSQLUSER || 'root',
      password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD || '',
      database: process.env.DB_NAME || process.env.MYSQLDATABASE || 'clash_of_minds',
      ...poolOptions,
      ...sslOptions(process.env.DB_HOST || process.env.MYSQLHOST)
    };

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Test connection
const testConnection = async () => {
  try {
    const connection = await pool.getConnection();
    console.log('✅ Database connected successfully');
    connection.release();
    return true;
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    return false;
  }
};

// Query helper
const query = async (sql, params) => {
  try {
    const [results] = await pool.query(sql, params || []);
    return results;
  } catch (error) {
    console.error('Query error:', error);
    throw error;
  }
};

// Transaction helper
const transaction = async (callback) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = {
  pool,
  query,
  transaction,
  testConnection
};
