import { DemoApi } from './demo';
import { HttpApi } from './http';
import type { Api, Session } from './types';

export const apiFor = (session: Session): Api =>
  session.server === 'demo' ? new DemoApi() : new HttpApi(session);

export * from './types';
