import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';

type PaymentState = 'form' | 'processing' | 'success' | 'failed' | 'too-large';

type PaymentData = {
  fee_type: string;
  student_id: string;
  currency: string;
  amount: string;
  ecocash_number: string;
};

type PaymentErrors = Partial<Record<keyof PaymentData, string>>;

const FEE_TYPES = ['tuition_fees', 'application_fees', 'examination_fees', 'library_fees'];
const CURRENCIES = ['USD', 'ZiG'];

// Set your Ecocash API endpoint and credentials here.
// WARNING: storing credentials in the mobile app is insecure. Only do this if you fully control the app distribution.
const PAYMENT_API_BASE_URL = 'http://localhost/api/ecocashpay.php?action=';
const ECOCASH_API_USERNAME = 'payer';
const ECOCASH_API_PASSWORD = 'P@ym3ntG@t3w@y';

function encodeBase64(value: string) {
  if (typeof btoa === 'function') {
    return btoa(value);
  }

  const utf8 = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_match, p1) =>
    String.fromCharCode(Number.parseInt(p1, 16)),
  );

  let output = '';
  let i = 0;
  while (i < utf8.length) {
    const chr1 = utf8.charCodeAt(i++);
    const chr2 = utf8.charCodeAt(i++);
    const chr3 = utf8.charCodeAt(i++);

    const enc1 = chr1 >> 2;
    const enc2 = ((chr1 & 3) << 4) | (chr2 >> 4);
    let enc3 = ((chr2 & 15) << 2) | (chr3 >> 6);
    let enc4 = chr3 & 63;

    if (Number.isNaN(chr2)) {
      enc3 = enc4 = 64;
    } else if (Number.isNaN(chr3)) {
      enc4 = 64;
    }

    output +=
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='[enc1] +
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='[enc2] +
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='[enc3] +
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='[enc4];
  }

  return output;
}

function getAuthHeader() {
  const authString = `${ECOCASH_API_USERNAME}:${ECOCASH_API_PASSWORD}`;
  return `Basic ${encodeBase64(authString)}`;
}

function sanitizeInput(value: string) {
  return value.replace(/<[^>]*>/g, '').trim();
}

function validatePaymentData(data: PaymentData): PaymentErrors {
  const errors: PaymentErrors = {};

  if (!data.student_id.trim()) {
    errors.student_id = 'Student ID is required';
  } else if (!/^[nNpP]0\d{7}[A-Za-z]$/.test(data.student_id.trim())) {
    errors.student_id = 'Invalid Student ID format (e.g. n0123456x or P0123456Z)';
  }

  if (!data.amount.trim()) {
    errors.amount = 'Amount is required';
  } else if (Number.isNaN(Number(data.amount)) || Number(data.amount) <= 0) {
    errors.amount = 'Amount must be a positive number';
  }

  if (!data.ecocash_number.trim()) {
    errors.ecocash_number = 'Ecocash number is required';
  } else if (!/^07\d{8}$/.test(data.ecocash_number.trim())) {
    errors.ecocash_number = 'Invalid Ecocash number format (07XXXXXXXX)';
  }

  if (!FEE_TYPES.includes(data.fee_type)) {
    errors.fee_type = 'Please select a valid fee type';
  }

  if (!CURRENCIES.includes(data.currency)) {
    errors.currency = 'Please select a valid currency';
  }

  return errors;
}

export default function App() {
  const [paymentState, setPaymentState] = useState<PaymentState>('form');
  const [paymentData, setPaymentData] = useState<PaymentData>({
    fee_type: 'tuition_fees',
    student_id: '',
    currency: 'USD',
    amount: '',
    ecocash_number: '',
  });
  const [errors, setErrors] = useState<PaymentErrors>({});
  const [clientCorrelator, setClientCorrelator] = useState('');
  const [maxAcceptedAmount, setMaxAcceptedAmount] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState('Preparing payment...');
  const [errorDetails, setErrorDetails] = useState<string | null>(null);

  useEffect(() => {
    if (paymentState === 'processing') {
      setStatusMessage('Initializing payment...');
    }
  }, [paymentState]);

  const updateField = (field: keyof PaymentData, value: string) => {
    setPaymentData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = async () => {
    const sanitizedData: PaymentData = {
      fee_type: sanitizeInput(paymentData.fee_type),
      student_id: sanitizeInput(paymentData.student_id),
      currency: sanitizeInput(paymentData.currency),
      amount: sanitizeInput(paymentData.amount),
      ecocash_number: sanitizeInput(paymentData.ecocash_number),
    };

    const validationErrors = validatePaymentData(sanitizedData);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
    setErrorDetails(null);
    setPaymentState('processing');
    setStatusMessage('Sending payment request...');

    try {
      const response = await fetch(`${PAYMENT_API_BASE_URL}makepayment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: getAuthHeader(),
        },
        body: JSON.stringify({
          ...sanitizedData,
          amount: Number.parseFloat(sanitizedData.amount),
        }),
      });

      const text = await response.text();
      let result: any;
      try {
        result = text ? JSON.parse(text) : {};
      } catch (parseError) {
        result = { status: 'error', message: 'Invalid JSON response', raw: text };
      }

      if (response.ok && result.status === 'success' && result.data?.clientCorrelator) {
        setClientCorrelator(result.data.clientCorrelator);
        pollPaymentStatus(result.data.clientCorrelator);
      } else if (result.error === 'AMOUNT_TOO_LARGE') {
        setMaxAcceptedAmount(result.data ?? null);
        setPaymentState('too-large');
      } else {
        const details = JSON.stringify({ status: result.status, message: result.message, error: result.error, data: result.data, raw: text });
        console.error('Payment initiation failed:', details);
        setErrorDetails(details);
        setPaymentState('failed');
      }
    } catch (error: any) {
      console.error('Payment request error:', error);
      setErrorDetails(error?.message ?? String(error));
      setPaymentState('failed');
    }
  };

  const pollPaymentStatus = async (correlator: string) => {
    setStatusMessage('Polling payment status...');
    const deadline = Date.now() + 20000;

    const poll = async () => {
      if (Date.now() >= deadline) {
        setErrorDetails('Transaction Timed Out');
        setPaymentState('failed');
        return;
      }

      try {
        const response = await fetch(`${PAYMENT_API_BASE_URL}pollpayment`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: getAuthHeader(),
          },
          body: JSON.stringify({ correlator }),
        });

        const text = await response.text();
        let data: any;
        try {
          data = text ? JSON.parse(text) : {};
        } catch (parseError) {
          data = { status: 'error', message: 'Invalid JSON response', raw: text };
        }

        if (response.ok && data.status === 'success') {
          const status = data.data?.transactionOperationStatus;
          if (status === 'COMPLETED') {
            setPaymentState('success');
            return;
          }
          if (status === 'FAILED') {
            setErrorDetails('Transaction failed');
            setPaymentState('failed');
            return;
          }
        }

        if (!response.ok || data.status !== 'success') {
          const details = JSON.stringify({ status: data.status, message: data.message, error: data.error, data: data.data, raw: text });
          console.error('Polling failed:', details);
          setErrorDetails(details);
          setPaymentState('failed');
          return;
        }

        setStatusMessage('Waiting for payment status...');
        setTimeout(poll, 2000);
      } catch (error) {
        console.error('Polling error:', error);
        setErrorDetails(error?.message ?? String(error));
        setPaymentState('failed');
      }
    };

    poll();
  };

  const resetForm = () => {
    setPaymentState('form');
    setPaymentData({
      fee_type: 'tuition_fees',
      student_id: '',
      currency: 'USD',
      amount: '',
      ecocash_number: '',
    });
    setErrors({});
    setClientCorrelator('');
    setMaxAcceptedAmount(null);
    setStatusMessage('Preparing payment...');
  };

  const renderForm = () => (
    <View style={styles.card}>
      <Text style={styles.title}>Ecocash Payment</Text>

      <Text style={styles.label}>Fee type</Text>
      <View style={styles.pickerRow}>
        {FEE_TYPES.map((type) => (
          <TouchableOpacity
            key={type}
            style={[
              styles.optionButton,
              paymentData.fee_type === type && styles.optionButtonSelected,
            ]}
            onPress={() => updateField('fee_type', type)}
          >
            <Text
              style={
                paymentData.fee_type === type
                  ? styles.optionTextSelected
                  : styles.optionText
              }
            >
              {type.replace('_', ' ')}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {errors.fee_type ? <Text style={styles.errorText}>{errors.fee_type}</Text> : null}

      <Text style={styles.label}>Student ID</Text>
      <TextInput
        style={styles.input}
        placeholder="n0123456x"
        value={paymentData.student_id}
        onChangeText={(value) => updateField('student_id', value)}
        autoCapitalize="none"
      />
      {errors.student_id ? <Text style={styles.errorText}>{errors.student_id}</Text> : null}

      <Text style={styles.label}>Currency</Text>
      <View style={styles.pickerRow}>
        {CURRENCIES.map((currency) => (
          <TouchableOpacity
            key={currency}
            style={[
              styles.optionButton,
              paymentData.currency === currency && styles.optionButtonSelected,
            ]}
            onPress={() => updateField('currency', currency)}
          >
            <Text
              style={
                paymentData.currency === currency
                  ? styles.optionTextSelected
                  : styles.optionText
              }
            >
              {currency}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {errors.currency ? <Text style={styles.errorText}>{errors.currency}</Text> : null}

      <Text style={styles.label}>Amount</Text>
      <TextInput
        style={styles.input}
        placeholder="100.00"
        keyboardType={Platform.OS === 'ios' ? 'decimal-pad' : 'numeric'}
        value={paymentData.amount}
        onChangeText={(value) => updateField('amount', value)}
      />
      {errors.amount ? <Text style={styles.errorText}>{errors.amount}</Text> : null}

      <Text style={styles.label}>Ecocash number</Text>
      <TextInput
        style={styles.input}
        placeholder="0773055966"
        keyboardType="phone-pad"
        value={paymentData.ecocash_number}
        onChangeText={(value) => updateField('ecocash_number', value)}
      />
      {errors.ecocash_number ? <Text style={styles.errorText}>{errors.ecocash_number}</Text> : null}

      <View style={styles.submitButton}>
        <Button title="Pay with Ecocash" onPress={handleSubmit} />
      </View>
    </View>
  );

  const renderProcessing = () => (
    <View style={styles.card}>
      <Text style={styles.title}>Processing Payment</Text>
      <Text style={styles.statusText}>{statusMessage}</Text>
      <ActivityIndicator size="large" color="#0b69ff" style={styles.spinner} />
      <Text style={styles.subText}>
        Transaction ID: {clientCorrelator || 'waiting for confirmation...'}
      </Text>
      <Button title="Cancel" onPress={resetForm} />
    </View>
  );

  const renderSuccess = () => (
    <View style={styles.card}>
      <Text style={styles.title}>Payment Complete</Text>
      <Text style={styles.successText}>Your payment was completed successfully.</Text>
      <Text style={styles.detailText}>Student ID: {paymentData.student_id}</Text>
      <Text style={styles.detailText}>Amount: {paymentData.amount} {paymentData.currency}</Text>
      <Text style={styles.detailText}>Ecocash: {paymentData.ecocash_number}</Text>
      <Text style={styles.detailText}>Reference: {clientCorrelator}</Text>
      <View style={styles.submitButton}>
        <Button title="Start New Payment" onPress={resetForm} />
      </View>
    </View>
  );

  const renderFailed = () => (
    <View style={styles.card}>
      <Text style={styles.title}>Payment Failed</Text>
      <Text style={styles.errorText}>There was a problem processing the payment.</Text>
      <Text style={styles.detailText}>Please check your details or try again.</Text>
      {errorDetails ? (
        <Text style={styles.errorDetails}>{errorDetails}</Text>
      ) : null}
      <View style={styles.submitButton}>
        <Button title="Try Again" onPress={resetForm} />
      </View>
    </View>
  );

  const renderTooLarge = () => (
    <View style={styles.card}>
      <Text style={styles.title}>Amount Too Large</Text>
      <Text style={styles.errorText}>
        The payment amount exceeds the maximum allowed value.
      </Text>
      <Text style={styles.detailText}>
        Maximum accepted amount: {maxAcceptedAmount ?? 'N/A'} {paymentData.currency}
      </Text>
      <View style={styles.submitButton}>
        <Button title="Adjust Amount" onPress={() => setPaymentState('form')} />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.container}>
        {paymentState === 'form' && renderForm()}
        {paymentState === 'processing' && renderProcessing()}
        {paymentState === 'success' && renderSuccess()}
        {paymentState === 'failed' && renderFailed()}
        {paymentState === 'too-large' && renderTooLarge()}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f2f7ff',
  },
  container: {
    flexGrow: 1,
    padding: 16,
    justifyContent: 'center',
    backgroundColor: '#f2f7ff',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 16,
    color: '#0f172a',
  },
  label: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  errorText: {
    color: '#dc2626',
    marginTop: 6,
    marginBottom: 2,
  },
  pickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  optionButton: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    marginRight: 8,
    marginBottom: 8,
  },
  optionButtonSelected: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  optionText: {
    color: '#0f172a',
  },
  optionTextSelected: {
    color: '#fff',
  },
  submitButton: {
    marginTop: 24,
  },
  statusText: {
    fontSize: 16,
    color: '#475569',
    marginBottom: 16,
  },
  subText: {
    fontSize: 15,
    color: '#64748b',
    marginBottom: 16,
  },
  spinner: {
    marginVertical: 24,
  },
  successText: {
    color: '#15803d',
    fontSize: 16,
    marginBottom: 16,
  },
  detailText: {
    fontSize: 16,
    color: '#334155',
    marginBottom: 8,
  },
  errorDetails: {
    fontSize: 12,
    color: '#7f1d1d',
    marginTop: 12,
    marginBottom: 8,
  },
});
