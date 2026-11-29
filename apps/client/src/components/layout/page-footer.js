import {cn} from 'cn';

export function PageFooter({className, children}) {
  return (
    <footer
      className={cn(
        'mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 pt-2 pb-[calc(var(--bottom-bar-height,0px)+--spacing(6))] text-sm text-muted-foreground md:px-6',
        className,
      )}
    >
      {children}
    </footer>
  );
}
