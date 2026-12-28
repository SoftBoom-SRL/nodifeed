import { defineRailway, github, postgres, preserve, project, service } from 'railway/iac'

// Si applica a mano con `railway config apply`. I valori con preserve() si scrivono una volta nel pannello di Railway.
export default defineRailway(() => {
  const db = postgres('postgres')

  const server = service('server', {
    source: github('SoftBoom-SRL/nodifeed', { branch: 'main', rootDirectory: 'server' }),
    build: { builder: 'DOCKERFILE', watchPatterns: ['server/**'] },
    healthcheck: '/health',
    healthcheckTimeout: 60,
    env: {
      DATABASE_URL: db.env.DATABASE_URL,
      PORT: '3000',
      IP_HEADER: 'x-real-ip',
      PUSH: 'expo',
      PUBLIC_URL: preserve(),
      EXPO_ACCESS_TOKEN: preserve(),
      OPERATOR_NAME: 'SoftBoom SRL',
      OPERATOR_ADDRESS: 'Via Dante Alighieri 15, 72019 San Vito dei Normanni (BR), Italia, P.IVA IT02376770745',
      SUPPORT_EMAIL: 'info@softboom.it',
      REVIEW_TOKEN: preserve(),
      REPORTS_WEBHOOK: preserve(),
    },
  })

  return project('nodifeed', { resources: [db, server] })
})
