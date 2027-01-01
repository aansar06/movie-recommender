import { describe, expectTypeOf, it } from 'vitest'

import type { components, paths } from '@/api/schema'

// Compile-time checks: `tsc -b` (make lint) fails if the generated types stop
// matching what the API returns. They also run as no-op tests in Vitest.
describe('generated API types (A38)', () => {
  it('describes GET /api/v1/me as returning the user id', () => {
    type MeResponse =
      paths['/api/v1/me']['get']['responses'][200]['content']['application/json']

    expectTypeOf<MeResponse>().toEqualTypeOf<components['schemas']['MeResponse']>()
    expectTypeOf<MeResponse>().toEqualTypeOf<{ user_id: string; is_demo: boolean }>()
  })

  it('describes GET /api/v1/health as returning status ok', () => {
    type HealthOk =
      paths['/api/v1/health']['get']['responses'][200]['content']['application/json']

    expectTypeOf<HealthOk>().toEqualTypeOf<{ status: 'ok' }>()
  })

  it('describes every documented error as { code, message }', () => {
    type Me = paths['/api/v1/me']['get']['responses']
    type Health = paths['/api/v1/health']['get']['responses']
    type ErrorBody = components['schemas']['ErrorResponse']

    expectTypeOf<ErrorBody>().toEqualTypeOf<{ code: string; message: string }>()
    expectTypeOf<Me[401]['content']['application/json']>().toEqualTypeOf<ErrorBody>()
    expectTypeOf<Me[503]['content']['application/json']>().toEqualTypeOf<ErrorBody>()
    expectTypeOf<Me[500]['content']['application/json']>().toEqualTypeOf<ErrorBody>()
    expectTypeOf<Health[503]['content']['application/json']>().toEqualTypeOf<ErrorBody>()
  })
})
