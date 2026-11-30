"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    const port = Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 4100);
    const host = process.env.BACKEND_HOST ?? '127.0.0.1';
    await app.listen(port, host);
    console.log(`NestJS backend running on http://${host}:${port}`);
}
bootstrap().catch((error) => {
    console.error('NestJS backend failed to start', error);
    process.exitCode = 1;
});
