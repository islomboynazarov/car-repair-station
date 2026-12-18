"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashPassword = hashPassword;
exports.comparePassword = comparePassword;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
/**
 * Hashes a plain-text password using bcryptjs with 10 salt rounds.
 */
async function hashPassword(plain) {
    return bcryptjs_1.default.hash(plain, 10);
}
/**
 * Compares a plain-text password against a stored hash.
 * Returns true if they match.
 */
async function comparePassword(plain, hash) {
    return bcryptjs_1.default.compare(plain, hash);
}
