"use strict";
/**
 * Integration tests for INC-06 — Vehicle CRUD API.
 *
 * Tests:
 *   - POST /api/vehicles — creates a vehicle (201)
 *   - POST /api/vehicles — duplicate VIN returns 409
 *   - POST /api/vehicles — missing required fields returns 400 with { error, details }
 *   - POST /api/vehicles — non-existent customerId returns 404
 *   - GET /api/vehicles — returns only non-soft-deleted vehicles
 *   - GET /api/vehicles/:id — returns a single vehicle
 *   - GET /api/vehicles/:id — returns 404 for unknown or soft-deleted vehicle
 *   - PATCH /api/vehicles/:id — updates editable fields and returns 200
 *   - DELETE /api/vehicles/:id — soft-deletes; record no longer appears in list
 *   - GET /api/vehicles/search?q= — matches on vin and licensePlate
 *   - RBAC: MECHANIC cannot create/update/delete vehicles (403)
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Set JWT_SECRET before any module code runs.
process.env.JWT_SECRET = 'test-jwt-secret-inc06-vehicles';
const vitest_1 = require("vitest");
const supertest_1 = __importDefault(require("supertest"));
const db_1 = require("../test-helpers/db");
const app_1 = __importDefault(require("../test-helpers/app"));
const jwt_1 = require("../utils/jwt");
// Tokens for different roles
let adminToken;
let advisorToken;
let mechanicToken;
// Seeded customer for vehicle creation
let customerId;
let employeeId;
// ---------------------------------------------------------------------------
// Suite setup / teardown
// ---------------------------------------------------------------------------
(0, vitest_1.beforeAll)(async () => {
    await (0, db_1.setupTestDb)();
    // Clean up any existing data
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    // Create a minimal employee and customer for tests
    const employee = await db_1.testPrisma.employee.create({
        data: {
            fullName: 'Vehicle Test Admin',
            role: 'ADMIN',
            hourlyRate: 0,
            passwordHash: 'hash-not-used',
        },
    });
    employeeId = employee.id;
    adminToken = (0, jwt_1.signToken)({ sub: employeeId, role: 'ADMIN' });
    advisorToken = (0, jwt_1.signToken)({ sub: employeeId, role: 'ADVISOR' });
    mechanicToken = (0, jwt_1.signToken)({ sub: employeeId, role: 'MECHANIC' });
    const customer = await db_1.testPrisma.customer.create({
        data: { fullName: 'Vehicle Test Customer', phone: '+1-555-VEH-0001' },
    });
    customerId = customer.id;
});
(0, vitest_1.afterAll)(async () => {
    await db_1.testPrisma.auditLog.deleteMany();
    await db_1.testPrisma.lineItem.deleteMany();
    await db_1.testPrisma.payment.deleteMany();
    await db_1.testPrisma.workOrder.deleteMany();
    await db_1.testPrisma.vehicle.deleteMany();
    await db_1.testPrisma.customer.deleteMany();
    await db_1.testPrisma.employee.deleteMany();
    await (0, db_1.teardownTestDb)();
});
// Clean up vehicles between tests to avoid state leakage
(0, vitest_1.beforeEach)(async () => {
    await db_1.testPrisma.vehicle.deleteMany();
});
// ---------------------------------------------------------------------------
// POST /api/vehicles
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('POST /api/vehicles', () => {
    (0, vitest_1.it)('TC-VEH-01: creates a vehicle and returns 201 with the new record', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId,
            make: 'Toyota',
            model: 'Corolla',
            year: 2022,
            vin: 'VIN-TC-VEH-001',
            licensePlate: 'VEH001',
            mileage: 5000,
            color: 'Silver',
        });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body).toHaveProperty('id');
        (0, vitest_1.expect)(res.body.make).toBe('Toyota');
        (0, vitest_1.expect)(res.body.model).toBe('Corolla');
        (0, vitest_1.expect)(res.body.year).toBe(2022);
        (0, vitest_1.expect)(res.body.vin).toBe('VIN-TC-VEH-001');
        (0, vitest_1.expect)(res.body.licensePlate).toBe('VEH001');
        (0, vitest_1.expect)(res.body.mileage).toBe(5000);
        (0, vitest_1.expect)(res.body.color).toBe('Silver');
        (0, vitest_1.expect)(res.body.customerId).toBe(customerId);
        (0, vitest_1.expect)(res.body.deletedAt).toBeNull();
    });
    (0, vitest_1.it)('TC-VEH-02: creates a vehicle with optional photoUrl', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${advisorToken}`)
            .send({
            customerId,
            make: 'Honda',
            model: 'Civic',
            year: 2021,
            vin: 'VIN-TC-VEH-002',
            licensePlate: 'VEH002',
            mileage: 10000,
            color: 'Blue',
            photoUrl: 'https://example.com/photo.jpg',
        });
        (0, vitest_1.expect)(res.status).toBe(201);
        (0, vitest_1.expect)(res.body.photoUrl).toBe('https://example.com/photo.jpg');
    });
    (0, vitest_1.it)('TC-VEH-03: returns 409 when VIN is a duplicate', async () => {
        // Create the first vehicle
        await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId,
            make: 'Ford',
            model: 'Focus',
            year: 2020,
            vin: 'VIN-DUPLICATE-001',
            licensePlate: 'DUP001',
            mileage: 1000,
            color: 'Black',
        });
        // Attempt duplicate VIN
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId,
            make: 'BMW',
            model: '3 Series',
            year: 2023,
            vin: 'VIN-DUPLICATE-001',
            licensePlate: 'DUP002',
            mileage: 0,
            color: 'White',
        });
        (0, vitest_1.expect)(res.status).toBe(409);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-VEH-04: returns 400 with { error, details } when customerId is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            make: 'Toyota',
            model: 'Camry',
            year: 2022,
            vin: 'VIN-NO-CUST-001',
            licensePlate: 'NC001',
            mileage: 0,
            color: 'Red',
        });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-VEH-05: returns 400 with { error, details } when make is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId,
            model: 'Camry',
            year: 2022,
            vin: 'VIN-NO-MAKE-001',
            licensePlate: 'NM001',
            mileage: 0,
            color: 'Red',
        });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-VEH-06: returns 400 with { error, details } when vin is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId,
            make: 'Toyota',
            model: 'Camry',
            year: 2022,
            licensePlate: 'NV001',
            mileage: 0,
            color: 'Red',
        });
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-VEH-07: returns 404 when customerId references a non-existent customer', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
            customerId: 'non-existent-customer-id',
            make: 'Toyota',
            model: 'Camry',
            year: 2022,
            vin: 'VIN-BAD-CUST-001',
            licensePlate: 'BC001',
            mileage: 0,
            color: 'Red',
        });
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-VEH-08: returns 403 when MECHANIC attempts to create a vehicle', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${mechanicToken}`)
            .send({
            customerId,
            make: 'Toyota',
            model: 'Camry',
            year: 2022,
            vin: 'VIN-MECH-001',
            licensePlate: 'MC001',
            mileage: 0,
            color: 'Red',
        });
        (0, vitest_1.expect)(res.status).toBe(403);
    });
});
// ---------------------------------------------------------------------------
// GET /api/vehicles
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles', () => {
    (0, vitest_1.it)('TC-VEH-09: returns all non-soft-deleted vehicles', async () => {
        // Active vehicles
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Toyota',
                model: 'Yaris',
                year: 2020,
                vin: 'VIN-LIST-001',
                licensePlate: 'LIST001',
                mileage: 10000,
                color: 'Green',
            },
        });
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Ford',
                model: 'Focus',
                year: 2019,
                vin: 'VIN-LIST-002',
                licensePlate: 'LIST002',
                mileage: 20000,
                color: 'Blue',
            },
        });
        // Soft-deleted vehicle
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'BMW',
                model: '1 Series',
                year: 2018,
                vin: 'VIN-LIST-DEL-001',
                licensePlate: 'LISTDEL',
                mileage: 30000,
                color: 'Black',
                deletedAt: new Date(),
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(2);
        const vins = res.body.map((v) => v.vin);
        (0, vitest_1.expect)(vins).toContain('VIN-LIST-001');
        (0, vitest_1.expect)(vins).toContain('VIN-LIST-002');
        (0, vitest_1.expect)(vins).not.toContain('VIN-LIST-DEL-001');
    });
});
// ---------------------------------------------------------------------------
// GET /api/vehicles/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/:id', () => {
    (0, vitest_1.it)('TC-VEH-10: returns a single vehicle', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Nissan',
                model: 'Altima',
                year: 2021,
                vin: 'VIN-SINGLE-001',
                licensePlate: 'SINGLE01',
                mileage: 15000,
                color: 'White',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.id).toBe(vehicle.id);
        (0, vitest_1.expect)(res.body.vin).toBe('VIN-SINGLE-001');
    });
    (0, vitest_1.it)('TC-VEH-11: returns 404 for a non-existent vehicle', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
    (0, vitest_1.it)('TC-VEH-12: returns 404 for a soft-deleted vehicle', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Mazda',
                model: 'CX-5',
                year: 2020,
                vin: 'VIN-SOFTDEL-001',
                licensePlate: 'SDEL01',
                mileage: 10000,
                color: 'Red',
                deletedAt: new Date(),
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
    });
});
// ---------------------------------------------------------------------------
// PATCH /api/vehicles/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('PATCH /api/vehicles/:id', () => {
    (0, vitest_1.it)('TC-VEH-13: updates mileage and color; returns 200', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Kia',
                model: 'Sportage',
                year: 2021,
                vin: 'VIN-PATCH-001',
                licensePlate: 'PATCH01',
                mileage: 10000,
                color: 'Gray',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ mileage: 15000, color: 'Dark Gray' });
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.mileage).toBe(15000);
        (0, vitest_1.expect)(res.body.color).toBe('Dark Gray');
        (0, vitest_1.expect)(res.body.id).toBe(vehicle.id);
    });
    (0, vitest_1.it)('TC-VEH-14: returns 404 when vehicle does not exist', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .patch('/api/vehicles/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ mileage: 5000 });
        (0, vitest_1.expect)(res.status).toBe(404);
    });
    (0, vitest_1.it)('TC-VEH-15: returns 403 when MECHANIC attempts to update', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Volvo',
                model: 'XC60',
                year: 2022,
                vin: 'VIN-RBAC-001',
                licensePlate: 'RBAC01',
                mileage: 1000,
                color: 'Blue',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${mechanicToken}`)
            .send({ mileage: 2000 });
        (0, vitest_1.expect)(res.status).toBe(403);
    });
    (0, vitest_1.it)('TC-VEH-16: returns 400 when no updatable fields are provided', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Subaru',
                model: 'Outback',
                year: 2021,
                vin: 'VIN-NOUPD-001',
                licensePlate: 'NOUPD01',
                mileage: 7000,
                color: 'Green',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .patch(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
});
// ---------------------------------------------------------------------------
// DELETE /api/vehicles/:id
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('DELETE /api/vehicles/:id', () => {
    (0, vitest_1.it)('TC-VEH-17: soft-deletes vehicle and returns 200; no longer in GET list', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Peugeot',
                model: '308',
                year: 2019,
                vin: 'VIN-DELETE-001',
                licensePlate: 'DEL001',
                mileage: 25000,
                color: 'Blue',
            },
        });
        const deleteRes = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(deleteRes.status).toBe(200);
        // Verify the deletedAt was set (not a hard delete)
        const inDb = await db_1.testPrisma.vehicle.findUnique({ where: { id: vehicle.id } });
        (0, vitest_1.expect)(inDb).not.toBeNull();
        (0, vitest_1.expect)(inDb.deletedAt).not.toBeNull();
        // Verify not in list
        const listRes = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles')
            .set('Authorization', `Bearer ${adminToken}`);
        const ids = listRes.body.map((v) => v.id);
        (0, vitest_1.expect)(ids).not.toContain(vehicle.id);
    });
    (0, vitest_1.it)('TC-VEH-18: returns 404 when trying to delete a non-existent vehicle', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .delete('/api/vehicles/non-existent-id')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(404);
    });
    (0, vitest_1.it)('TC-VEH-19: returns 403 when MECHANIC attempts to delete', async () => {
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Renault',
                model: 'Megane',
                year: 2020,
                vin: 'VIN-RBAC-DEL-001',
                licensePlate: 'RBACD01',
                mileage: 12000,
                color: 'Red',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${mechanicToken}`);
        (0, vitest_1.expect)(res.status).toBe(403);
    });
});
// ---------------------------------------------------------------------------
// GET /api/vehicles/search?q=
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('GET /api/vehicles/search', () => {
    (0, vitest_1.it)('TC-VEH-20: matches vehicles by VIN', async () => {
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'VIN Search Car',
                model: 'Model A',
                year: 2022,
                vin: 'VIN-SEARCH-ABC123',
                licensePlate: 'SRCH001',
                mileage: 1000,
                color: 'Black',
            },
        });
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Other Car',
                model: 'Model B',
                year: 2022,
                vin: 'VIN-OTHER-XYZ789',
                licensePlate: 'SRCH002',
                mileage: 2000,
                color: 'White',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/search?q=ABC123')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(1);
        (0, vitest_1.expect)(res.body[0].vin).toBe('VIN-SEARCH-ABC123');
    });
    (0, vitest_1.it)('TC-VEH-21: matches vehicles by licensePlate', async () => {
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Plate Car',
                model: 'Model C',
                year: 2021,
                vin: 'VIN-PLATE-001',
                licensePlate: 'XYZ-PLATE-999',
                mileage: 3000,
                color: 'Green',
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/search?q=PLATE-999')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(Array.isArray(res.body)).toBe(true);
        (0, vitest_1.expect)(res.body).toHaveLength(1);
        (0, vitest_1.expect)(res.body[0].licensePlate).toBe('XYZ-PLATE-999');
    });
    (0, vitest_1.it)('TC-VEH-22: excludes soft-deleted vehicles from search results', async () => {
        await db_1.testPrisma.vehicle.create({
            data: {
                customerId,
                make: 'Deleted Search Car',
                model: 'Model D',
                year: 2020,
                vin: 'VIN-SOFTDEL-SEARCH-001',
                licensePlate: 'SDELS01',
                mileage: 5000,
                color: 'Red',
                deletedAt: new Date(),
            },
        });
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/search?q=VIN-SOFTDEL-SEARCH')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body).toHaveLength(0);
    });
    (0, vitest_1.it)('TC-VEH-23: returns 400 when q parameter is missing', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/search')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
        (0, vitest_1.expect)(res.body).toHaveProperty('details');
    });
    (0, vitest_1.it)('TC-VEH-24: returns 400 when q parameter is empty', async () => {
        const res = await (0, supertest_1.default)(app_1.default)
            .get('/api/vehicles/search?q=')
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(400);
        (0, vitest_1.expect)(res.body).toHaveProperty('error');
    });
});
// ---------------------------------------------------------------------------
// Soft-delete — historical WorkOrder records preserved for deleted vehicles
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('soft-delete — vehicle deletion preserves historical WorkOrder records', () => {
    // Work orders reference vehicles which are deleted by the outer beforeEach.
    // Clean up work orders after each test so FK constraints are not violated.
    (0, vitest_1.afterEach)(async () => {
        await db_1.testPrisma.workOrder.deleteMany();
    });
    (0, vitest_1.it)('TC-VEH-25: soft-deleting a vehicle does NOT remove its WorkOrder records', async () => {
        // Create a fresh vehicle
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customerId,
                make: 'VH Hist Car',
                model: 'Model H',
                year: 2020,
                vin: 'VIN-HIST-VEH-001',
                licensePlate: 'VH001',
                mileage: 8000,
                color: 'Gray',
            },
        });
        const employee = await db_1.testPrisma.employee.findFirst();
        // Create a work order for the vehicle
        const wo = await db_1.testPrisma.workOrder.create({
            data: {
                vehicleId: vehicle.id,
                advisorId: employee.id,
                intakeDate: new Date('2026-02-01T09:00:00Z'),
                complaint: 'Vehicle history test',
                status: 'Closed',
                totalAmount: 200,
                paidAmount: 200,
            },
        });
        // Soft-delete the vehicle
        const deleteRes = await (0, supertest_1.default)(app_1.default)
            .delete(`/api/vehicles/${vehicle.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(deleteRes.status).toBe(200);
        // WorkOrder must still exist in the DB (soft-delete must not cascade hard-delete)
        const woInDb = await db_1.testPrisma.workOrder.findUnique({ where: { id: wo.id } });
        (0, vitest_1.expect)(woInDb).not.toBeNull();
        (0, vitest_1.expect)(woInDb.id).toBe(wo.id);
        // WorkOrder is still accessible via GET /api/work-orders/:id
        const getRes = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${wo.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(getRes.status).toBe(200);
        (0, vitest_1.expect)(getRes.body.id).toBe(wo.id);
    });
    (0, vitest_1.it)('TC-VEH-26: soft-deleted vehicle still appears in GET /api/work-orders list (historical record)', async () => {
        // Create a vehicle, work order, then soft-delete the vehicle
        const vehicle = await db_1.testPrisma.vehicle.create({
            data: {
                customerId: customerId,
                make: 'VH Hist Car 2',
                model: 'Model I',
                year: 2019,
                vin: 'VIN-HIST-VEH-002',
                licensePlate: 'VH002',
                mileage: 25000,
                color: 'Red',
            },
        });
        const employee = await db_1.testPrisma.employee.findFirst();
        const wo = await db_1.testPrisma.workOrder.create({
            data: {
                vehicleId: vehicle.id,
                advisorId: employee.id,
                intakeDate: new Date('2026-03-01T09:00:00Z'),
                complaint: 'Historical vehicle WO',
                status: 'InProgress',
                totalAmount: 0,
                paidAmount: 0,
            },
        });
        // Soft-delete the vehicle
        await db_1.testPrisma.vehicle.update({
            where: { id: vehicle.id },
            data: { deletedAt: new Date() },
        });
        // The work order should still be retrievable
        const res = await (0, supertest_1.default)(app_1.default)
            .get(`/api/work-orders/${wo.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        (0, vitest_1.expect)(res.status).toBe(200);
        (0, vitest_1.expect)(res.body.vehicleId).toBe(vehicle.id);
    });
});
