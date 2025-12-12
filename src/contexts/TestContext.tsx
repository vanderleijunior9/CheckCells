import React, { createContext, useContext, useState, ReactNode } from 'react';

interface TestContextType {
  isTestActive: boolean;
  setTestActive: (active: boolean) => void;
}

const TestContext = createContext<TestContextType | undefined>(undefined);

export function TestProvider({ children }: { children: ReactNode }) {
  const [isTestActive, setIsTestActive] = useState(false);

  return (
    <TestContext.Provider value={{ isTestActive, setTestActive: setIsTestActive }}>
      {children}
    </TestContext.Provider>
  );
}

export function useTest() {
  const context = useContext(TestContext);
  if (context === undefined) {
    throw new Error('useTest must be used within a TestProvider');
  }
  return context;
}

