import { useContext } from 'react'
import { OpenRecordsContext, type OpenRecordsState } from './openRecordsContext'

export function useOpenRecords(): OpenRecordsState {
  const value = useContext(OpenRecordsContext)
  if (!value) throw new Error('useOpenRecords doit être utilisé sous <OpenRecordsProvider>.')
  return value
}
