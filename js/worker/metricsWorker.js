import { MetricsSession } from '../model/metricsSession.js';

const session = new MetricsSession(reply => self.postMessage(reply));
self.addEventListener('message', ({ data }) => session.receive(data));
