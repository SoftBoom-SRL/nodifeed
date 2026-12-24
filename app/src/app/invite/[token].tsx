import { OpenLink } from '@/components/open-link';

/** dlist://invite/<token>?server=<indirizzo> */
export default function Invite() {
  return <OpenLink kind="invite" />;
}
