"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createAuthRouter = createAuthRouter;
const express_1 = require("express");
const password_1 = require("../utils/password");
const jwt_1 = require("../utils/jwt");
/**
 * Creates and returns the auth router.
 *
 * The Prisma client is injected so the same router factory can be used
 * in tests (with testPrisma) and in production (with the real client).
 *
 * Login identifier: `fullName` (Employee has no email field per the schema).
 */
function createAuthRouter(prisma) {
    const router = (0, express_1.Router)();
    /**
     * POST /api/auth/login
     * Body: { fullName: string, password: string }
     * Response 200: { token: string }
     * Response 401: { error: "Invalid credentials" }
     */
    router.post('/login', async (req, res) => {
        const { fullName, password } = req.body;
        if (typeof fullName !== 'string' || fullName.trim() === '') {
            res.status(400).json({ error: 'fullName is required', details: 'fullName must be a non-empty string' });
            return;
        }
        if (typeof password !== 'string' || password === '') {
            res.status(400).json({ error: 'password is required', details: 'password must be a non-empty string' });
            return;
        }
        const employee = await prisma.employee.findFirst({
            where: { fullName: fullName.trim() },
        });
        if (!employee) {
            res.status(401).json({ error: 'Invalid credentials' });
            return;
        }
        const passwordValid = await (0, password_1.comparePassword)(password, employee.passwordHash);
        if (!passwordValid) {
            res.status(401).json({ error: 'Invalid credentials' });
            return;
        }
        const token = (0, jwt_1.signToken)({
            sub: employee.id,
            role: employee.role,
        });
        res.json({ token });
    });
    return router;
}
