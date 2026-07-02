export function webOrigin(value?: string) {
  return (value || 'http://localhost:5173').replace(/\/+$/, '');
}
