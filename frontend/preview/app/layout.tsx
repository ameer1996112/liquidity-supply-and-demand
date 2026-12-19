import type { Metadata } from 'next';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/outfit/400.css';
import '@/app/globals.css';
import '@/styles/sovereign-terminal.css';

export const metadata: Metadata = {
  title: 'TradeOps | Synthetic Dashboard',
  description: 'Local, read-only EUR/USD signal examples',
};

export default function PreviewLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang='en' data-theme='dark' className='dark'>
      <body className='antialiased font-sans'>{children}</body>
    </html>
  );
}
