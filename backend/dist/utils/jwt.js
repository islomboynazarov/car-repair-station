"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signToken = signToken;
exports.verifyToken = verifyToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
function getSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET environment variable is not set');
    }
    return secret;
}
/**
 * Signs a JWT token containing the given payload.
 * Token expires in 8 hours.
 */
function signToken(payload) {
    return jsonwebtoken_1.default.sign(payload, getSecret(), { expiresIn: '8h' });
}
/**
 * Verifies a JWT token and returns the decoded payload.
 * Throws if the token is invalid or expired.
 */
function verifyToken(token) {
    const decoded = jsonwebtoken_1.default.verify(token, getSecret());
    return decoded;
}
