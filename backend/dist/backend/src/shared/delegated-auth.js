"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildDelegatedIdentityHeaders = buildDelegatedIdentityHeaders;
exports.verifyDelegatedIdentity = verifyDelegatedIdentity;
const crypto = __importStar(require("node:crypto"));
function resolveDelegatedBackendSecret() {
    const secret = process.env.NESTJS_BACKEND_SHARED_SECRET ??
        process.env.BACKEND_SHARED_SECRET ??
        process.env.NEXTAUTH_SECRET ??
        'development-secret-key-at-least-32-characters';
    if (!secret || !secret.trim()) {
        throw new Error('Delegated backend secret is not configured.');
    }
    return secret.trim();
}
function normalizeHeaderValue(value) {
    if (Array.isArray(value)) {
        return value[0];
    }
    return value;
}
function buildDelegatedIdentityHeaders(input) {
    const issuedAt = input.issuedAt ?? Date.now();
    const nonce = input.nonce ?? crypto.randomBytes(12).toString('hex');
    const audience = input.audience ?? 'sanduta-art-backend';
    const payload = JSON.stringify({
        userId: input.userId,
        email: input.email,
        role: input.role,
        scope: input.scope,
        audience,
        issuedAt,
        nonce,
        command: input.command
            ? {
                commandId: input.command.commandId,
                resourceId: input.command.resourceId,
                method: input.command.method,
                payloadHash: input.command.payloadHash,
            }
            : null,
    });
    const signature = crypto.createHmac('sha256', resolveDelegatedBackendSecret()).update(payload).digest('hex');
    return {
        'x-sanduta-backend-token': resolveDelegatedBackendSecret(),
        'x-sanduta-delegated-user-id': input.userId,
        'x-sanduta-delegated-user-email': input.email,
        'x-sanduta-delegated-user-role': input.role,
        'x-sanduta-delegated-scope': input.scope,
        'x-sanduta-delegated-audience': audience,
        'x-sanduta-delegated-identity': payload,
        'x-sanduta-delegated-signature': signature,
        'x-sanduta-delegated-issued-at': String(issuedAt),
        'x-sanduta-delegated-nonce': nonce,
    };
}
function verifyDelegatedIdentity(headers, options) {
    const token = normalizeHeaderValue(headers['x-sanduta-backend-token']);
    const expectedSecret = resolveDelegatedBackendSecret();
    if (!token || token !== expectedSecret) {
        throw new Error('Missing or invalid backend token.');
    }
    const identityValue = normalizeHeaderValue(headers['x-sanduta-delegated-identity']);
    const signatureValue = normalizeHeaderValue(headers['x-sanduta-delegated-signature']);
    if (!identityValue || !signatureValue) {
        throw new Error('Missing delegated identity payload.');
    }
    let payload;
    try {
        payload = JSON.parse(identityValue);
    }
    catch {
        throw new Error('Invalid delegated identity payload.');
    }
    const expectedSignature = crypto
        .createHmac('sha256', expectedSecret)
        .update(identityValue)
        .digest('hex');
    if (expectedSignature !== signatureValue) {
        throw new Error('Forged delegated identity payload.');
    }
    const userId = typeof payload.userId === 'string' ? payload.userId : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const role = typeof payload.role === 'string' ? payload.role : '';
    const scope = typeof payload.scope === 'string' ? payload.scope : '';
    const audience = typeof payload.audience === 'string' ? payload.audience : '';
    const issuedAt = typeof payload.issuedAt === 'number' ? payload.issuedAt : Number(payload.issuedAt ?? 0);
    const payloadCommand = payload.command && typeof payload.command === 'object'
        ? payload.command
        : null;
    if (!userId || !email || !role) {
        throw new Error('Incomplete delegated identity payload.');
    }
    const headerValues = {
        userId: normalizeHeaderValue(headers['x-sanduta-delegated-user-id']),
        email: normalizeHeaderValue(headers['x-sanduta-delegated-user-email']),
        role: normalizeHeaderValue(headers['x-sanduta-delegated-user-role']),
        scope: normalizeHeaderValue(headers['x-sanduta-delegated-scope']),
        audience: normalizeHeaderValue(headers['x-sanduta-delegated-audience']),
        issuedAt: normalizeHeaderValue(headers['x-sanduta-delegated-issued-at']),
        nonce: normalizeHeaderValue(headers['x-sanduta-delegated-nonce']),
    };
    if (headerValues.userId !== userId ||
        headerValues.email !== email ||
        headerValues.role !== role ||
        headerValues.scope !== scope ||
        headerValues.audience !== audience ||
        String(headerValues.issuedAt) !== String(payload.issuedAt ?? '') ||
        headerValues.nonce !== (typeof payload.nonce === 'string' ? payload.nonce : '')) {
        throw new Error('Forged delegated identity payload.');
    }
    if (audience !== 'sanduta-art-backend') {
        throw new Error('Invalid delegated identity audience.');
    }
    if (scope !== options.scope) {
        throw new Error('Delegated identity scope mismatch.');
    }
    const maxAgeMs = options.maxAgeMs ?? 60_000;
    const ageMs = Date.now() - issuedAt;
    if (issuedAt <= 0 || ageMs > maxAgeMs) {
        throw new Error('Delegated identity expired or stale.');
    }
    if (!options.allowedRoles.includes(role)) {
        throw new Error('Forbidden delegated identity role.');
    }
    const command = payloadCommand
        ? {
            commandId: typeof payloadCommand.commandId === 'string' ? payloadCommand.commandId : '',
            resourceId: typeof payloadCommand.resourceId === 'string' ? payloadCommand.resourceId : '',
            method: typeof payloadCommand.method === 'string' ? payloadCommand.method.toUpperCase() : '',
            payloadHash: typeof payloadCommand.payloadHash === 'string' ? payloadCommand.payloadHash : '',
        }
        : null;
    if (options.expectedCommand) {
        if (!command || !command.commandId || !command.resourceId || !command.method || !command.payloadHash) {
            throw new Error('Missing delegated command identity payload.');
        }
        if (command.resourceId !== options.expectedCommand.resourceId ||
            command.method !== options.expectedCommand.method.toUpperCase() ||
            command.payloadHash !== options.expectedCommand.payloadHash) {
            throw new Error('Delegated command identity mismatch.');
        }
    }
    return { userId, email, role, command };
}
