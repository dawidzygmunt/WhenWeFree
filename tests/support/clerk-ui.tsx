/** Stand-in for Clerk's components, controlled by `session.signedIn`. */
export const session = { signedIn: false };

type Props = { children: React.ReactNode };
export const SignedIn = ({ children }: Props) => (session.signedIn ? children : null);
export const SignedOut = ({ children }: Props) => (session.signedIn ? null : children);
export const UserButton = () => <button>Konto</button>;
export const SignIn = () => <p>Formularz logowania</p>;
export const SignUp = () => <p>Formularz rejestracji</p>;
