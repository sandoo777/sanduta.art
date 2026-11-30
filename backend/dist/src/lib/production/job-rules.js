"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MachineReservationError = void 0;
exports.canTransitionProductionStatus = canTransitionProductionStatus;
exports.calculateOutsourceFinancials = calculateOutsourceFinancials;
exports.reserveMachineAtomically = reserveMachineAtomically;
const client_1 = require("@prisma/client");
const PRODUCTION_STATUS_TRANSITIONS = {
    PENDING: ["IN_PROGRESS", "ON_HOLD", "CANCELED"],
    IN_PROGRESS: ["ON_HOLD", "COMPLETED", "CANCELED"],
    ON_HOLD: ["IN_PROGRESS", "CANCELED"],
    COMPLETED: [],
    CANCELED: [],
};
function canTransitionProductionStatus(currentStatus, nextStatus) {
    if (currentStatus === nextStatus)
        return true;
    return PRODUCTION_STATUS_TRANSITIONS[currentStatus]?.includes(nextStatus) ?? false;
}
function calculateOutsourceFinancials({ quantity, supplierCostPerUnit, supplierCostPerM2, markupPercent, }) {
    const safeQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
    const unitCost = Number(supplierCostPerUnit ?? 0);
    const sqmCost = Number(supplierCostPerM2 ?? 0);
    const markup = Number(markupPercent ?? 0);
    const outsourcedCost = safeQuantity * (unitCost + sqmCost);
    const outsourcedProfit = outsourcedCost * (markup / 100);
    return {
        estimatedCost: outsourcedCost,
        outsourcedCost,
        outsourcedProfit,
    };
}
class MachineReservationError extends Error {
    statusCode;
    constructor(message, statusCode) {
        super(message);
        this.name = "MachineReservationError";
        this.statusCode = statusCode;
    }
}
exports.MachineReservationError = MachineReservationError;
async function reserveMachineAtomically(db, machineId) {
    const reserved = await db.machine.updateMany({
        where: {
            id: machineId,
            active: true,
            status: client_1.MachineStatus.AVAILABLE,
        },
        data: {
            status: client_1.MachineStatus.BUSY,
        },
    });
    if (reserved.count === 1) {
        return;
    }
    const machine = await db.machine.findUnique({
        where: { id: machineId },
        select: {
            name: true,
            active: true,
            status: true,
        },
    });
    if (!machine) {
        throw new MachineReservationError("Machine not found", 404);
    }
    if (!machine.active) {
        throw new MachineReservationError(`Echipamentul "${machine.name}" este inactiv`, 409);
    }
    if (machine.status === client_1.MachineStatus.BUSY) {
        throw new MachineReservationError(`Echipamentul "${machine.name}" este deja ocupat de alt job`, 409);
    }
    if (machine.status === client_1.MachineStatus.MAINTENANCE) {
        throw new MachineReservationError(`Echipamentul "${machine.name}" este în mentenanță`, 409);
    }
    throw new MachineReservationError(`Echipamentul "${machine.name}" nu poate fi alocat`, 409);
}
