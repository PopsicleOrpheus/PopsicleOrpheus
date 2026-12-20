import React from "react";

interface SettingsGroupProps {
  title?: string;
  description?: string;
  children: React.ReactNode;
}

export const SettingsGroup: React.FC<SettingsGroupProps> = ({
  title,
  description,
  children,
}) => {
  return (
    <div className="space-y-2">
      {title && (
        <div className="px-1">
          <h2
            data-ui="group-title"
            className="text-[13px] font-semibold text-text"
          >
            {title}
          </h2>
          {description && (
            <p className="text-xs text-ink-2 mt-0.5">{description}</p>
          )}
        </div>
      )}
      <div
        data-ui="card"
        className="bg-surface border border-line rounded-2xl overflow-visible shadow-[0_1px_2px_rgba(29,39,64,.05),0_8px_24px_-18px_rgba(29,39,64,.25)]"
      >
        <div className="divide-y divide-line">{children}</div>
      </div>
    </div>
  );
};
