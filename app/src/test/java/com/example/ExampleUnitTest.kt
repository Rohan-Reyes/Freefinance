package com.example

import com.example.util.CurrencyUtils
import org.junit.Assert.*
import org.junit.Test

/**
 * Example local unit test, which will execute on the development machine (host).
 *
 * See [testing documentation](http://d.android.com/tools/testing).
 */
class ExampleUnitTest {
  @Test
  fun addition_isCorrect() {
    assertEquals(4, 2 + 2)
  }

  @Test
  fun formatCurrency_hideMoneyPreservesDigitsAndDecimal() {
    assertEquals("₱*,***.**", CurrencyUtils.formatCurrency(1250.50, "PHP", hideMoney = true))
    assertEquals("$**.**", CurrencyUtils.formatCurrency(45.0, "USD", hideMoney = true))
    assertEquals("-€***.**", CurrencyUtils.formatCurrency(-200.0, "EUR", hideMoney = true))
    assertEquals("*,***.** PHP", CurrencyUtils.formatCurrency(1250.50, "PHP", hideMoney = true, showSymbol = false, includeCode = true))
  }
}
