export interface INotifier { notify(userId: string, event: string): Promise<void>; }

export class CustomerIoNotifier implements INotifier {
  constructor(private readonly http: HttpClient) {}
  async notify(userId: string, event: string) { await this.http.post('/events', { userId, event }); }
}

export class HttpClient { post(url: string, body: unknown) { return Promise.resolve(); } }

export class SignupService {
  constructor(private notifier: INotifier, private users: UserStore) {}
  register(email: string) { return this.users.create(email); }
}

export class UserStore { create(email: string) { return email; } }

@Module({ providers: [SignupService, { provide: INotifier, useClass: CustomerIoNotifier }] })
export class UserModule {}
