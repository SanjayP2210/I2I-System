import { Body, Controller, Module, Post, Put } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from './app.setup';

@Controller()
class EchoController {
  @Post('echo') echo(@Body() b: { text?: string }) { return { length: b?.text?.length ?? null }; }
  @Put('settings/print-profile') logo(@Body() b: { text?: string }) { return { length: b?.text?.length ?? null }; }
}
@Module({ controllers: [EchoController] })
class EchoModule {}

/** The larger body limit of the print profile must not switch off the JSON parser of every other route. */
describe('configureApp body limits', () => {
  it('every route still reads JSON; only the print profile takes more than 100 KB', async () => {
    const app = configureApp((await Test.createTestingModule({ imports: [EchoModule] }).compile()).createNestApplication({ logger: false }));
    await app.init();
    const big = { text: 'x'.repeat(200 * 1024) };
    const http = request(app.getHttpServer());
    expect((await http.post('/api/v1/echo').send({ text: 'abc' })).body).toEqual({ length: 3 });
    const tooBig = await http.post('/api/v1/echo').send(big);
    // 6f: refused in the standard error body, never the parser's own page.
    expect([tooBig.status, tooBig.body.code]).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect((await http.put('/api/v1/settings/print-profile').send(big)).body).toEqual({ length: big.text.length });
    await app.close();
  });
});
