import TextLink from '@/components/text-link';
import AuthLayout from '@/layouts/auth-layout';
import { Head } from '@inertiajs/react';

/** While the operators have paused sign-ups, or the demo is full: a message instead of the sign-up form. */
export default function SignUpsPaused({ full }: { full: boolean }) {
    return (
        <AuthLayout
            title={full ? 'The demo is full' : 'Sign-ups are paused'}
            description={
                full ? 'Teams are wiped every day, so there’s room again soon.' : 'We’re not taking new teams right now. Please check back soon.'
            }
        >
            <Head title="Sign-ups are paused" />
            <div className="text-muted-foreground space-y-4 text-center text-sm">
                <p>Invited by your team? Open the link in your invitation to join them.</p>
                <p>
                    Already have an account? <TextLink href={route('login')}>Log in</TextLink>
                </p>
            </div>
        </AuthLayout>
    );
}
