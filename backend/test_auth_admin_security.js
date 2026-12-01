/**
 * Comprehensive Authentication, RBAC Admin, Privacy, Rate-Limit & DB Persistence Test Suite
 * Safely snapshots and restores fasal_drishti_persistent_db.json after verification.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');

const DB_PATH = path.join(__dirname, 'data', 'fasal_drishti_persistent_db.json');
const originalDbBackup = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, 'utf8') : null;

// Set test admin bootstrap password BEFORE loading server/persistentStore
process.env.ADMIN_BOOTSTRAP_PASSWORD = process.env.ADMIN_BOOTSTRAP_PASSWORD || 'FasalAdminTest@2026!';
process.env.NODE_ENV = 'test';

const { app } = require('./server');
const persistentStore = require('./utils/persistentStore');

function requestJson(baseUrl, method, urlPath, { body = null, token = null } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlPath, baseUrl);
    const payload = body ? JSON.stringify(body) : null;
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(parsed, { method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch (_) {
          json = { raw: data };
        }
        resolve({ status: res.statusCode, headers: res.headers, data: json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function assert(cond, message) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runTests() {
  // Reload store cleanly after setting env
  persistentStore.reload();

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let passed = 0;

  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`✅ PASS [${passed}]: ${name}`);
  };

  try {
    const farmerPhoneRaw = '+91 97123-45678';
    const farmerPhoneClean = '9712345678';
    const farmerPass = 'KisanTest#2026';
    let farmerToken = null;
    let farmerRefreshToken = null;
    let farmerId = null;

    await check('1 & 2. Register farmer with normalized phone & privilege escalation blocked', async () => {
      const res = await requestJson(baseUrl, 'POST', '/api/auth/register', {
        body: {
          name: 'Suresh Test Kisan',
          phone: farmerPhoneRaw,
          password: farmerPass,
          role: 'admin', // attempted privilege escalation MUST be ignored
          state: 'Uttar Pradesh',
          district: 'Gorakhpur',
          mainCrop: 'Wheat',
          farmSize: 2.5,
        },
      });
      assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`);
      assert(res.data.success === true, 'Expected success=true');
      assert(res.data.user.role === 'farmer', `Expected forced role=farmer, got ${res.data.user.role}`);
      assert(res.data.user.phone === farmerPhoneClean, `Expected clean phone ${farmerPhoneClean}, got ${res.data.user.phone}`);
      assert(!res.data.user.password && !res.data.user.refreshTokens, 'Sensitive credentials must not be in response');

      const dbRecord = persistentStore.getUserByPhone(farmerPhoneClean);
      assert(dbRecord, 'User must exist in persistent database');
      assert(dbRecord.password && dbRecord.password.startsWith('$2'), 'Password must be bcrypt-hashed');
      assert(dbRecord.password !== farmerPass, 'Password must never be stored in plaintext');
      farmerId = res.data.user.id;
    });

    await check('3. Login succeeds with both 10-digit and +91 normalized phone', async () => {
      const r1 = await requestJson(baseUrl, 'POST', '/api/auth/login', {
        body: { phone: farmerPhoneClean, password: farmerPass },
      });
      assert(r1.status === 200 && r1.data.success, `10-digit login failed: ${JSON.stringify(r1.data)}`);
      const r2 = await requestJson(baseUrl, 'POST', '/api/auth/login', {
        body: { phone: `+91${farmerPhoneClean}`, password: farmerPass },
      });
      assert(r2.status === 200 && r2.data.success, `+91 login failed: ${JSON.stringify(r2.data)}`);
      farmerToken = r2.data.accessToken;
      farmerRefreshToken = r2.data.refreshToken;
      assert(farmerToken && farmerRefreshToken, 'Both access and refresh tokens required');
    });

    await check('4. Session validation (/me), refresh token rotation, and forged demo-admin rejection', async () => {
      const meRes = await requestJson(baseUrl, 'GET', '/api/auth/me', { token: farmerToken });
      assert(meRes.status === 200 && meRes.data.user.id === farmerId, 'GET /auth/me must restore session');

      const forgedAdmin = await requestJson(baseUrl, 'GET', '/api/admin/stats', {
        token: 'krishi_demo_jwt_token_admin_2026',
      });
      assert(forgedAdmin.status === 401, `Forged static admin demo token must be rejected 401, got ${forgedAdmin.status}`);

      const refreshRes = await requestJson(baseUrl, 'POST', '/api/auth/refresh', {
        body: { refreshToken: farmerRefreshToken },
      });
      assert(refreshRes.status === 200 && refreshRes.data.refreshToken !== farmerRefreshToken, 'Refresh token must rotate');

      const oldReuse = await requestJson(baseUrl, 'POST', '/api/auth/refresh', {
        body: { refreshToken: farmerRefreshToken },
      });
      assert(oldReuse.status === 401, 'Old rotated refresh token must be rejected');

      farmerToken = refreshRes.data.accessToken;
      farmerRefreshToken = refreshRes.data.refreshToken;
    });

    await check('5. Logout revokes session while preserving account, farm data, and allowing re-login', async () => {
      const fieldSave = await requestJson(baseUrl, 'POST', '/api/farmer/fields', {
        token: farmerToken,
        body: {
          fieldName: 'Suresh Wheat Plot',
          crop: 'Wheat',
          areaAcres: 2.5,
          points: [
            { lat: 26.75, lng: 83.22 },
            { lat: 26.751, lng: 83.22 },
            { lat: 26.751, lng: 83.221 },
            { lat: 26.75, lng: 83.221 },
          ],
        },
      });
      assert(fieldSave.status === 200 || fieldSave.status === 201, `Field save failed: ${fieldSave.status}`);

      const out = await requestJson(baseUrl, 'POST', '/api/auth/logout', {
        token: farmerToken,
        body: { refreshToken: farmerRefreshToken },
      });
      assert(out.status === 200 && out.data.success, 'Logout must succeed');

      const afterLogoutRefresh = await requestJson(baseUrl, 'POST', '/api/auth/refresh', {
        body: { refreshToken: farmerRefreshToken },
      });
      assert(afterLogoutRefresh.status === 401, 'Logged-out refresh token must be revoked');

      const relogin = await requestJson(baseUrl, 'POST', '/api/auth/login', {
        body: { phone: farmerPhoneClean, password: farmerPass },
      });
      assert(relogin.status === 200 && relogin.data.success, 'Re-login after logout must succeed');
      farmerToken = relogin.data.accessToken;

      const fieldsAfter = await requestJson(baseUrl, 'GET', '/api/farmer/fields', { token: farmerToken });
      assert(
        Array.isArray(fieldsAfter.data.data) && fieldsAfter.data.data.some((f) => f.fieldName === 'Suresh Wheat Plot'),
        'Farm mapping must persist after logout & re-login'
      );
    });

    await check('6 & 7. Duplicate phone registration rejected & wrong password rejected cleanly', async () => {
      const dup = await requestJson(baseUrl, 'POST', '/api/auth/register', {
        body: { name: 'Dup User', phone: farmerPhoneClean, password: 'AnotherPassword1' },
      });
      assert(dup.status === 409 && dup.data.code === 'PHONE_EXISTS', `Expected 409 PHONE_EXISTS, got ${dup.status}`);

      const wrong = await requestJson(baseUrl, 'POST', '/api/auth/login', {
        body: { phone: farmerPhoneClean, password: 'WrongPassword999' },
      });
      assert(wrong.status === 401 && wrong.data.code === 'WRONG_PASSWORD', `Expected 401 WRONG_PASSWORD, got ${wrong.status}`);
    });

    await check('8. Multi-tenant isolation: Farmer B cannot see Farmer A farms or data', async () => {
      const bReg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
        body: { name: 'Second Farmer B', phone: '9712345679', password: 'PasswordB123' },
      });
      assert(bReg.status === 201, 'Farmer B registration must succeed');
      const bToken = bReg.data.accessToken;

      const bFields = await requestJson(baseUrl, 'GET', '/api/farmer/fields', { token: bToken });
      const leaksA = (bFields.data.data || []).some((f) => f.fieldName === 'Suresh Wheat Plot' || f.farmerId === farmerId);
      assert(!leaksA, 'Farmer B must NEVER see Farmer A mapped fields');
    });

    await check('9. Farmer blocked from Admin endpoints, admin demo login, and admin login portal', async () => {
      const aStats = await requestJson(baseUrl, 'GET', '/api/admin/stats', { token: farmerToken });
      assert(aStats.status === 403, `Farmer GET /admin/stats must return 403, got ${aStats.status}`);

      const aUsers = await requestJson(baseUrl, 'GET', '/api/admin/users', { token: farmerToken });
      assert(aUsers.status === 403, `Farmer GET /admin/users must return 403, got ${aUsers.status}`);

      const aActivity = await requestJson(baseUrl, 'GET', '/api/admin/login-activity', { token: farmerToken });
      assert(aActivity.status === 403, `Farmer GET /admin/login-activity must return 403, got ${aActivity.status}`);

      const aDemo = await requestJson(baseUrl, 'POST', '/api/auth/demo-login', { body: { role: 'admin' } });
      assert(aDemo.status === 403, `Admin demo-login must return 403, got ${aDemo.status}`);

      const aPortal = await requestJson(baseUrl, 'POST', '/api/auth/admin/login', {
        body: { phone: farmerPhoneClean, password: farmerPass },
      });
      assert(aPortal.status === 403, `Farmer attempting /auth/admin/login must return 403, got ${aPortal.status}`);
    });

    await check('10. Authorized Admin login (configured ADMIN_PHONE/ADMIN_PASSWORD), legacy demo admin blocked, RBAC data, suspend toggle & audit logs', async () => {
      const testAdminPhone = process.env.ADMIN_PHONE || '6999990001';
      const testAdminPass = process.env.ADMIN_PASSWORD || 'TestAdminEnv#2026!';
      process.env.ADMIN_PHONE = testAdminPhone;
      process.env.ADMIN_PASSWORD = testAdminPass;

      const oldDemoAdmin = await requestJson(baseUrl, 'POST', '/api/auth/admin/login', {
        body: { phone: '9876599999', password: process.env.ADMIN_BOOTSTRAP_PASSWORD },
      });
      assert(oldDemoAdmin.status === 403, `Conflicting old demo admin must be blocked when ADMIN_PHONE is configured, got ${oldDemoAdmin.status}`);

      const admLogin = await requestJson(baseUrl, 'POST', '/api/auth/admin/login', {
        body: { phone: testAdminPhone, password: testAdminPass },
      });
      assert(admLogin.status === 200 && admLogin.data.user.role === 'admin', `Admin login failed: ${JSON.stringify(admLogin.data)}`);
      let adminToken = admLogin.data.accessToken;
      let adminRefresh = admLogin.data.refreshToken;

      const admRefreshRes = await requestJson(baseUrl, 'POST', '/api/auth/refresh', {
        body: { refreshToken: adminRefresh },
      });
      assert(admRefreshRes.status === 200 && admRefreshRes.data.user.role === 'admin', 'Admin session refresh must succeed');
      adminToken = admRefreshRes.data.accessToken;
      adminRefresh = admRefreshRes.data.refreshToken;

      const admLogout = await requestJson(baseUrl, 'POST', '/api/auth/logout', {
        token: adminToken,
        body: { refreshToken: adminRefresh },
      });
      assert(admLogout.status === 200, 'Admin logout must succeed');

      const admRelogin = await requestJson(baseUrl, 'POST', '/api/auth/admin/login', {
        body: { phone: testAdminPhone, password: testAdminPass },
      });
      assert(admRelogin.status === 200 && admRelogin.data.user.role === 'admin', 'Admin re-login after logout must succeed');
      adminToken = admRelogin.data.accessToken;

      const usersRes = await requestJson(baseUrl, 'GET', '/api/admin/users', { token: adminToken });
      assert(usersRes.status === 200 && Array.isArray(usersRes.data.data), 'Admin GET /users failed');
      const hasSecretLeak = usersRes.data.data.some((u) => 'password' in u || 'refreshTokens' in u);
      assert(!hasSecretLeak, 'Admin user list must NEVER contain password or refreshTokens');
      assert(usersRes.data.data.some((u) => u.id === farmerId && u.lastLoginAt && u.createdAt), 'Admin view must show ID, timestamps, phone, status');

      const actRes = await requestJson(baseUrl, 'GET', '/api/admin/login-activity', { token: adminToken });
      assert(actRes.status === 200 && actRes.data.privacyNotice, 'Login activity & privacy notice required');
      assert(actRes.data.data.some((e) => e.eventType === 'login_failed'), 'Failed login attempt must be logged');
      assert(actRes.data.data.some((e) => e.eventType === 'admin_login_success'), 'Admin login success must be logged');

      const suspendRes = await requestJson(baseUrl, 'PATCH', `/api/admin/users/${farmerId}/status`, {
        token: adminToken,
        body: { accountStatus: 'suspended' },
      });
      assert(suspendRes.status === 200 && suspendRes.data.data.accountStatus === 'suspended', 'Suspend toggle must work');

      const suspendedLogin = await requestJson(baseUrl, 'POST', '/api/auth/login', {
        body: { phone: farmerPhoneClean, password: farmerPass },
      });
      assert(suspendedLogin.status === 403, `Suspended user login must return 403, got ${suspendedLogin.status}`);

      const auditRes = await requestJson(baseUrl, 'GET', '/api/admin/audit-logs', { token: adminToken });
      assert(auditRes.status === 200 && auditRes.data.data.some((l) => l.action === 'update_user_status'), 'Admin audit log must record status change');
    });

    await check('11. Rate limiting triggers 429 on repeated brute-force login attempts', async () => {
      let got429 = false;
      for (let i = 0; i < 12; i++) {
        const r = await requestJson(baseUrl, 'POST', '/api/auth/login', {
          body: { phone: '9799999999', password: 'WrongPassword' },
        });
        if (r.status === 429 && r.data.code === 'RATE_LIMITED') {
          got429 = true;
          break;
        }
      }
      assert(got429, 'Login endpoint must enforce 429 RATE_LIMITED after repeated attempts');
    });

    await check('12. Existing farmer records & KIPM demo field remain intact', async () => {
      const users = persistentStore.getAllUsers();
      assert(users.length >= 31, `Expected >= 31 existing users preserved, got ${users.length}`);
      const kipmFields = persistentStore.getFields('usr_farmer_demo_01');
      assert(kipmFields.some((f) => f.id === 'field_kipm_paddy_01'), 'Existing KIPM paddy field mapping must stay intact');
    });

    console.log(`\n🎉 ALL ${passed} SECURITY & AUTHENTICATION TESTS PASSED!`);
  } finally {
    server.close();
    // Restore original persistent DB file so test accounts don't pollute live data
    if (originalDbBackup !== null) {
      fs.writeFileSync(DB_PATH, originalDbBackup, 'utf8');
      persistentStore.reload();
      console.log('♻️  Original persistent DB cleanly restored (0 test pollution, all 31 existing accounts preserved).');
    }
  }
}

runTests().catch((err) => {
  console.error('❌ TEST SUITE FAILED:', err);
  if (originalDbBackup !== null) {
    fs.writeFileSync(DB_PATH, originalDbBackup, 'utf8');
  }
  process.exit(1);
});
