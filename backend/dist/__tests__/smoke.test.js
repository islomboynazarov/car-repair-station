"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
(0, vitest_1.test)('smoke: arithmetic sanity check', () => {
    (0, vitest_1.expect)(1 + 1).toBe(2);
});
