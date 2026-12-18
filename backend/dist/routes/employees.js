"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createEmployeeRouter = createEmployeeRouter;
const express_1 = require("express");
const requireRole_1 = require("../middleware/requireRole");
const CatalogService_1 = require("../services/CatalogService");
/**
 * Creates and returns the employees router.
 *
 * All routes require ADMIN role.
 *
 * Routes:
 *   GET    /             — list all employees (passwordHash omitted)
 *   POST   /             — create employee (hashes password internally)
 *   PATCH  /:id          — update non-sensitive employee fields
 */
function createEmployeeRouter(prisma) {
    const router = (0, express_1.Router)();
    // All employee routes require ADMIN role
    router.use((0, requireRole_1.requireRole)('ADMIN'));
    // GET /api/employees
    router.get('/', async (_req, res) => {
        try {
            const employees = await (0, CatalogService_1.listEmployees)(prisma);
            res.json(employees);
        }
        catch {
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // POST /api/employees
    router.post('/', async (req, res) => {
        const { fullName, role, hourlyRate, specialization, password } = req.body;
        if (typeof fullName !== 'string' || fullName.trim() === '') {
            res.status(400).json({ error: 'fullName is required', details: 'fullName must be a non-empty string' });
            return;
        }
        if (role !== 'ADMIN' && role !== 'ADVISOR' && role !== 'MECHANIC') {
            res.status(400).json({ error: 'role is required', details: 'role must be ADMIN, ADVISOR, or MECHANIC' });
            return;
        }
        if (typeof hourlyRate !== 'number' || isNaN(hourlyRate) || hourlyRate < 0) {
            res.status(400).json({ error: 'hourlyRate is required', details: 'hourlyRate must be a non-negative number' });
            return;
        }
        if (typeof password !== 'string' || password === '') {
            res.status(400).json({ error: 'password is required', details: 'password must be a non-empty string' });
            return;
        }
        if (specialization !== undefined && typeof specialization !== 'string') {
            res.status(400).json({ error: 'specialization must be a string' });
            return;
        }
        try {
            const employee = await (0, CatalogService_1.createEmployee)(prisma, {
                fullName: fullName.trim(),
                role,
                hourlyRate,
                specialization: typeof specialization === 'string' ? specialization.trim() : undefined,
                password,
            });
            res.status(201).json(employee);
        }
        catch (err) {
            const error = err;
            if (error.statusCode === 409) {
                res.status(409).json({ error: error.message });
                return;
            }
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    // PATCH /api/employees/:id
    router.patch('/:id', async (req, res) => {
        const id = req.params['id'];
        const { fullName, role, hourlyRate, specialization } = req.body;
        const updateData = {};
        if (fullName !== undefined) {
            if (typeof fullName !== 'string' || fullName.trim() === '') {
                res.status(400).json({ error: 'fullName must be a non-empty string' });
                return;
            }
            updateData.fullName = fullName.trim();
        }
        if (role !== undefined) {
            if (role !== 'ADMIN' && role !== 'ADVISOR' && role !== 'MECHANIC') {
                res.status(400).json({ error: 'role must be ADMIN, ADVISOR, or MECHANIC' });
                return;
            }
            updateData.role = role;
        }
        if (hourlyRate !== undefined) {
            if (typeof hourlyRate !== 'number' || isNaN(hourlyRate) || hourlyRate < 0) {
                res.status(400).json({ error: 'hourlyRate must be a non-negative number' });
                return;
            }
            updateData.hourlyRate = hourlyRate;
        }
        if (specialization !== undefined) {
            if (typeof specialization !== 'string') {
                res.status(400).json({ error: 'specialization must be a string' });
                return;
            }
            updateData.specialization = specialization.trim();
        }
        try {
            const employee = await (0, CatalogService_1.updateEmployee)(prisma, id, updateData);
            res.json(employee);
        }
        catch (err) {
            const error = err;
            if (error.statusCode === 404) {
                res.status(404).json({ error: error.message });
                return;
            }
            res.status(500).json({ error: 'Internal server error' });
        }
    });
    return router;
}
