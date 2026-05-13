<?php
// npx expo start --web
// for web development, we need to allow CORS requests from our frontend (running on localhost:8081) to this backend (running on localhost:8080). The following headers enable CORS for our local testing environment. In production, you would want to restrict the allowed origins and methods more tightly.
header('Access-Control-Allow-Origin: http://localhost:8081');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Credentials: true');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}
/////

class ecocashpay_local
{
    private $db;
    private $config;

    /**
     * Constructor sets up local database and credentials
     */
    public function __construct()
    {
        // 1. LOCAL MYSQL CREDENTIALS
        $db_host = 'localhost';
        $db_user = 'root';
        $db_pass = 'dread_woman';
        $db_name = 'edurole';

        $this->db = new mysqli($db_host, $db_user, $db_pass, $db_name);

        if ($this->db->connect_error) {
            die("Connection failed: " . $this->db->connect_error);
        }

        // 2. LOCAL ECOCASH API CREDENTIALS
        $this->config = [
            'username' => 'payer',
            'password' => 'P@ym3ntG@t3w@y'
        ];
    }

    /**
     * Replacement for core->httpResponse
     */
    private function sendResponse($data, $code = 200)
    {
        http_response_code($code);
        header("Content-Type: application/json");
        echo json_encode($data);
        exit;
    }

    /**
     * Replacement for core->logEvent
     */
    private function log($message)
    {
        error_log("[EcoCash Test] " . $message);
    }

    public function authenticate()
    {
        try {
            $headers = getallheaders();

            if (!isset($headers['Authorization'])) {
                $this->log('Missing Authorization Header');
                $this->sendResponse(['error' => 'Unauthorized'], 401);
            }

            $authHeader = $headers['Authorization'];
            $b64creds = substr($authHeader, 6);
            $decoded = base64_decode($b64creds);
            list($username, $password) = explode(":", $decoded, 2);

            if ($username != $this->config['username'] || $password != $this->config['password']) {
                $this->log('Invalid Credentials');
                $this->sendResponse(['error' => 'Invalid Credentials'], 401);
            }
        } catch (Exception $e) {
            $this->sendResponse(['error' => $e->getMessage()], 401);
        }
    }

    public function pollPayment()
    {
        try {
            $response = [];
            $request_body = json_decode(file_get_contents("php://input"), true);
            $correlator = $request_body['correlator'] ?? null;

            if (!$correlator) {
                // Modified to use standard mysqli
                $sql = "SELECT * FROM ecocash_transactions WHERE transaction_status LIKE '%PENDING%' ORDER BY date_created DESC LIMIT 1";
                $result = $this->db->query($sql);

                if ($result && $result->num_rows > 0) {
                    $row = $result->fetch_assoc();
                    $correlator = $row['client_correlator'];
                } else {
                    $this->sendResponse(['status' => 'error', 'data' => 'No pending transactions found']);
                }
            }


            // ... (CURL logic remains largely the same) ...
            $curl = curl_init();

            curl_setopt_array($curl, array(
                CURLOPT_URL => 'https://payonline.econet.co.zw/ecocashGateway/payment/v1/263775165319/transactions/amount/' . $correlator,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_ENCODING => '',
                CURLOPT_MAXREDIRS => 10,
                CURLOPT_TIMEOUT => 0,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
                CURLOPT_CUSTOMREQUEST => 'GET',
                CURLOPT_HTTPHEADER => array(
                    'Authorization: Basic VmFyc2l0eTpTYzNTS2lROTEwUElGYVNR'
                ),
            ));

            $ecocash_response = curl_exec($curl);

            $http_status = curl_getinfo($curl, CURLINFO_HTTP_CODE);

            curl_close($curl);

 
              
             //echo $http_status; die;// $ecocash_response; die;

            if ($http_status == 200) {

                $ecocash_response_arr = json_decode($ecocash_response, true);

                //print_r($ecocash_response_arr); die;

                if (isset($ecocash_response_arr['clientCorrelator'])) {

                    $transaction_status = $ecocash_response_arr['transactionOperationStatus'];


                    $ecocash_reference = '';

                    if ($transaction_status == 'COMPLETED') {

                        $ecocash_reference = $ecocash_response_arr['ecocashReference'];

                    }

                    $update_transaction_sql = "UPDATE ecocash_transactions SET transaction_status = '" . $transaction_status . "' , ecocash_reference = '" . $ecocash_reference . "' , date_updated = NOW() WHERE client_correlator = '" . $correlator . "'";

                    $this->db->query($update_transaction_sql);

                    $response['status'] = 'success';

                    $data['transactionOperationStatus'] = $transaction_status;
                    $response['data'] = $data;

                } else {

                    $response['status'] = 'error';
                    $response['data'] = 'Unexpected response received from service provider';

                }

            } else {

                $response['status'] = 'error';
                $response['data'] = 'HTTP status ' . $http_status . ' received from service provider';

            }

            // Just replace $this->core->database->doInsertQuery with $this->db->query($update_sql)
            // and $this->core->httpResponse->ok($response) with $this->sendResponse($response)
            $this->sendResponse($response);

        } catch (Exception $e) {
            $this->sendResponse(['status' => 'error', 'message' => $e->getMessage()], 500);
        }
    }

    public function makePayment()
    {
        try {
            $request_body = json_decode(file_get_contents("php://input"), true);
            $response = [];

            // Standardizing inputs
            $fees_type = $request_body['fee_type'] ?? null;
            $student_id = $request_body['student_id'] ?? null;
            $currency = $request_body['currency'] ?? null;
            $amount = $request_body['amount'] ?? null;
            $ecocash_number = $request_body['ecocash_number'] ?? null;

            if (!$fees_type || !$student_id || !$currency || !$amount || !$ecocash_number) {
                $this->sendResponse(['status' => 'error', 'data' => 'Missing parameters'], 400);
            }

            $correlator = 'NUST' . date('Ymdhis');

            // --- EXTERNAL API CALL (CURL) ---
            $curl = curl_init();

            curl_setopt_array($curl, array(
                CURLOPT_URL => 'https://payonline.econet.co.zw/ecocashGateway/payment/v1/transactions/amount',
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_ENCODING => '',
                CURLOPT_MAXREDIRS => 10,
                CURLOPT_TIMEOUT => 0,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
                CURLOPT_CUSTOMREQUEST => 'POST',
                CURLOPT_POSTFIELDS => '{
                "clientCorrelator": "' . $correlator . '",
                "notifyUrl": "http://mysite.com/notifyURL",
                "referenceCode": "' . $correlator . '",
                "tranType": "MER",
                "endUserId": "' . $ecocash_number . '",
                "remarks": "NUST",
                "transactionOperationStatus": "Charged",
                "paymentAmount": {
                    "charginginformation": {
                        "amount": ' . $amount . ',
                        "currency": "' . $currency . '",
                        "description": "' . $fees_type . '"
                    },
                    "chargeMetaData": {
                        "channel": "WEB",
                        "purchaseCategoryCode": "Online Payment",
                        "onBeHalfOf": "' . $student_id . '"
                    }
                },
                "merchantCode": "053142",
                "merchantPin": "1357",
                "merchantNumber": "783337572",
                "currencyCode": "' . $currency . '",
                "countryCode": "ZW",
                "terminalID": "Online service",
                "location": "PO Box AC 939 Ascot, Bulawayo",
                "superMerchantName": "NUST",
                "merchantName": "NUST"
            }',
                CURLOPT_HTTPHEADER => array(
                    'Content-Type: application/json',
                    'Authorization: Basic VmFyc2l0eTpTYzNTS2lROTEwUElGYVNR'
                ),
            ));

            $ecocash_response = curl_exec($curl);

            $http_status = curl_getinfo($curl, CURLINFO_HTTP_CODE);

            curl_close($curl);

            $server_reference = '';

            $ecocash_reference = '';

            $transaction_status = '';

            $transaction_date = date('Y-m-d');

                        if ($http_status == 200) {

                $ecocash_response_arr = json_decode($ecocash_response, true);

                /*
                   if client correlator is set then assume all other variables are return
                */
                if (isset($ecocash_response_arr['clientCorrelator'])) {

                    $server_reference = $ecocash_response_arr['serverReferenceCode'];
                    $transaction_status = $ecocash_response_arr['transactionOperationStatus'];

                    $response['status'] = 'success';

                    $response_data['clientCorrelator'] = $correlator;

                    $response_data['endUserId'] = $ecocash_number;

                    $response['data'] = $response_data;


                }//Check error message code for amount too large
                else if (isset($ecocash_response_arr['messageId']) && $ecocash_response_arr['messageId'] == 'SVC0007') {

                    $response['status'] = 'error';
                    $response['error'] = 'AMOUNT_TOO_LARGE';
                    $response['data'] = $ecocash_response_arr['text'];

                } else {

                    $response['status'] = 'error';

                    $response['data'] = 'Client correlator not set from service provider';

                }

            } else {

                $response['status'] = 'error';

                $response['data'] = 'HTTP status ' . $http_status . ' received from service provider';

            }



            // Example of DB Insert using local mysqli
            $insert_sql = "INSERT INTO ecocash_transactions (student_id, client_correlator, amount) VALUES ('$student_id', '$correlator', '$amount')";
            $this->db->query($insert_sql);

            // $this->sendResponse(['status' => 'success', 'correlator' => $correlator]);
            $this->sendResponse(['status' => 'success', 'data' => $response['data']]);

        } catch (Exception $e) {
            $this->sendResponse(['error' => $e->getMessage()], 500);
        }
    }
}

// --- LOCAL RUNNER ---
$api = new ecocashpay_local();

// Simulate the router logic
$action = $_GET['action'] ?? 'makepayment';

if ($action == 'makepayment') {
    $api->makePayment();
} elseif ($action == 'pollpayment') {
    $api->pollPayment();
}