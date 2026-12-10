export type DemoProvider = 'google' | 'apple';

export interface DemoProviderIdentity {
  id: string;
  name: string;
  email: string;
}

// These fixed identities exercise account linking and registration without contacting a provider.
export const demoProviderIdentities: Record<DemoProvider, readonly DemoProviderIdentity[]> = {
  google: [
    { id: 'google-demo-amaya', name: 'Amaya Silva', email: 'amaya.google@example.test' },
    { id: 'google-demo-malith', name: 'Malith Perera', email: 'malith.google@example.test' },
    { id: 'google-demo-nimal', name: 'Nimal Fernando', email: 'nimal@gmail.com' },
  ],
  apple: [
    { id: 'apple-demo-nethmi', name: 'Nethmi Perera', email: 'nethmi.apple@example.test' },
    { id: 'apple-demo-sahan', name: 'Sahan Silva', email: 'sahan.relay@example.test' },
  ],
};
