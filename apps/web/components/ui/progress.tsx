import * as React from 'react';
import { cn } from '@/lib/utils';

type ProgressProps = React.ProgressHTMLAttributes<HTMLProgressElement>;

const Progress = React.forwardRef<HTMLProgressElement, ProgressProps>(
  ({ className, ...props }, ref) => (
    <progress
      ref={ref}
      data-slot="progress"
      className={cn(
        'shadcn-progress h-2.5 w-full overflow-hidden rounded-full bg-secondary',
        className
      )}
      {...props}
    />
  )
);
Progress.displayName = 'Progress';

export { Progress };
