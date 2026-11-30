import { AppException } from '../common/app.exception.js';
import { LoginAttemptsService } from './login-attempts.service.js';

describe('LoginAttemptsService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const fail = (service: LoginAttemptsService, times: number) => {
        for (let i = 0; i < times; i++) service.recordFailure('a@x.com', '1.1.1.1');
    };

    it('blocks the 6th attempt with a Retry-After', () => {
        const service = new LoginAttemptsService();
        fail(service, 5);
        try {
            service.assertAllowed('a@x.com', '1.1.1.1');
            expect.unreachable();
        } catch (error) {
            expect((error as AppException).getResponse()).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 900 });
        }
    });

    it('is tracked per email and IP', () => {
        const service = new LoginAttemptsService();
        fail(service, 5);
        expect(() => service.assertAllowed('b@x.com', '1.1.1.1')).not.toThrow();
        expect(() => service.assertAllowed('a@x.com', '2.2.2.2')).not.toThrow();
    });

    it('forgets failures after 15 minutes and after a success', () => {
        const service = new LoginAttemptsService();
        fail(service, 5);
        vi.advanceTimersByTime(15 * 60 * 1000 + 1);
        expect(() => service.assertAllowed('a@x.com', '1.1.1.1')).not.toThrow();

        fail(service, 5);
        service.reset('a@x.com', '1.1.1.1');
        expect(() => service.assertAllowed('a@x.com', '1.1.1.1')).not.toThrow();
    });
});